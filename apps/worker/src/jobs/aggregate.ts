import {
  abilities, abilityDisables, aggCohortHero, aggCohortItem, aggGroupDaily, aggGroupTotals, aggHero, aggHeroDaily, aggHeroAbilityPoints, aggHeroDisable, aggHeroDuration, aggHeroItem, aggHeroPair, aggHeroSkillBuild,
  aggHeroProfile, aggHeroSkillPath, aggHeroStartSet, aggHeroTalent, aggLaneMatchup, heroes, items, patches, type Db,
} from '@dm/db';
import { disableHitValue, HERO_NOTES, ROLE_PROFILES_ENABLED, isCoreItem, STANDARD_ORDER_POINTS, type DisableKind } from '@dm/shared';
import { desc, eq, sql, type SQL } from 'drizzle-orm';
import { getState, setState } from '../lib/state.ts';

/** Slot boundaries (seconds) — keep in sync with ITEM_SLOTS in @dm/shared. */
const EARLY_END = 15 * 60;
const MID_END = 30 * 60;
const MIN_DURATION_S = 10 * 60;
/**
 * Item timings and starting items come from OpenDota's purchase logs (the od-purchases sample) once a
 * group has this many sampled matches in the patch (15,000 ≈ 150 games for the median hero role): they're complete, while STRATZ's purchase list misses
 * Bottle and items newer than its item data. Until then, from STRATZ.
 */
const ITEM_OD_MIN_MATCHES = Number(process.env.ITEM_OD_MIN_MATCHES) || 15000;
export const ITEM_SOURCE_KEY = 'item-source';
/**
 * STRATZ's purchase list is broken for a hero on a day (e.g. a new hero its parser doesn't know: finished
 * items missing) when most of its parsed games end holding 2+ core items the list doesn't have. Normal
 * heroes stay under ~15% (items newer than STRATZ's data); Bex & Bogg's first days were ~94%.
 */
const STRATZ_ITEMS_MISSING = 2;
const STRATZ_ITEMS_BAD_SHARE = 0.5;
const STRATZ_ITEMS_MIN_GAMES = 20;
/** Items that may end in the inventory without being bought (combined, dropped or picked up). */
const NOT_ALWAYS_BOUGHT = new Set(['ward_dispenser', 'gem', 'rapier', 'aegis', 'cheese', 'refresher_shard', 'ultimate_scepter_2', 'aghanims_shard']);
/** A skill order point is shown only when at least this many games followed the order up to it. */
const PATH_MIN_GAMES = 10;
export type ItemSources = Record<string, Record<string, { source: 'opendota' | 'stratz'; odMatches: number }>>;

/** Each player row once for "all positions" (0) and once for its own position (when known). */
/** Pass an id list as one int[] parameter (drizzle would otherwise expand arrays into a value list). */
const intArray = (ids: number[]) => sql`${`{${ids.map((n) => Math.trunc(n)).join(',')}}`}::int[]`;

/** A short name for a query in the timing log: its target table. */
function stepLabel(q: SQL): string {
  const text = q.queryChunks.map((c) => (typeof c === 'object' && c && 'value' in c ? (c as { value: string[] }).value.join('') : ' ? ')).join('');
  return text.match(/(?:insert into|create temp table|update|with)\s+(\w+)/i)?.[1] ?? text.trim().slice(0, 30);
}

const POS = sql.raw(`cross join lateral unnest(case when p.position is null then array[0] else array[0, p.position] end) as pos`);

/**
 * Rebuilds every aggregate table for the given gameplay patches (default: the current one plus
 * any patch that received new matches in the last 6 hours). Runs as one transaction per patch,
 * so the site never sees a half-built patch.
 */
export async function aggregate(db: Db, patchesToBuild?: string[]): Promise<string[]> {
  const list = patchesToBuild ?? (await patchesNeedingRebuild(db));
  const itemRows = await db.select({ id: items.id, name: items.name, qual: items.qual, cost: items.cost, components: items.components }).from(items);
  const coreIds = itemRows.filter(isCoreItem).map((i) => i.id);
  const checkIds = itemRows.filter((i) => isCoreItem(i) && (i.cost ?? 0) >= 1000 && !NOT_ALWAYS_BOUGHT.has(i.name)).map((i) => i.id);
  // Skill points in the shown order: the standard 17 (hero level 18) unless a hero note says otherwise.
  const heroIdByName = new Map((await db.select({ id: heroes.id, name: heroes.name }).from(heroes)).map((h) => [h.name, h.id]));
  const pointsFor = Object.entries(HERO_NOTES).filter(([n, note]) => note.orderPoints && heroIdByName.has(n))
    .map(([n, note]) => [heroIdByName.get(n)!, note.orderPoints!] as const);
  const maxPoints = Math.max(STANDARD_ORDER_POINTS, ...pointsFor.map(([, n]) => n));
  const orderPoints = sql.raw(pointsFor.length
    ? `case t.hero_id ${pointsFor.map(([id, n]) => `when ${Math.trunc(id)} then ${Math.trunc(n)}`).join(' ')} else ${STANDARD_ORDER_POINTS} end`
    : String(STANDARD_ORDER_POINTS));
  const talentIds = (await db.select({ id: abilities.id }).from(abilities).where(eq(abilities.isTalent, true))).map((a) => a.id);
  // Disable value and seconds per ability level (see PROFILE.disabler), for disabler scores.
  const dis = (ROLE_PROFILES_ENABLED ? await db.select().from(abilityDisables) : []).map((r) => ({
    ability_id: r.abilityId, kind: r.kind, count_by: r.countBy, ticks: r.ticks,
    vals: r.durations.map((d, i) => disableHitValue(r.kind as DisableKind, d, r.slowPct?.[Math.min(i, r.slowPct.length - 1)])),
    secs: r.durations.map((d) => (r.kind === 'slow' ? 0 : d)),
  }));
  if (ROLE_PROFILES_ENABLED && !dis.length) console.warn('[aggregate] ability_disables is empty (run sync-disables): disabler scores will be 0');

  const built: string[] = [];
  for (const patch of list) {
    const started = Date.now();
    // A patch whose raw matches were pruned keeps its last aggregates instead of being wiped.
    const [has] = await db.execute<{ ok: boolean }>(sql`
      select exists (select 1 from matches m join patches pa on pa.id = m.patch_id where pa.major_version = ${patch}) as ok`);
    if (!has?.ok) { console.log(`[aggregate] ${patch}: no raw matches, keeping existing aggregates`); continue; }
    const odCounts = await db.execute<{ grp: string; n: number }>(sql`
      select g.grp, count(*)::int as n
      from matches m
      join patches pa on pa.id = m.patch_id
      cross join lateral (values ('divine_plus'::text, m.divine_plus), ('top1000'::text, m.top1000)) as g(grp, ok)
      where g.ok and m.od_parsed and pa.major_version = ${patch} and not m.has_leaver and m.duration_s >= ${MIN_DURATION_S}
      group by g.grp`);
    const sources: ItemSources[string] = {};
    for (const grp of ['divine_plus', 'top1000']) {
      const n = [...odCounts].find((r) => r.grp === grp)?.n ?? 0;
      sources[grp] = { source: n >= ITEM_OD_MIN_MATCHES ? 'opendota' : 'stratz', odMatches: n };
    }
    const odGroups = Object.keys(sources).filter((g) => sources[g]!.source === 'opendota');
    const odGrp = sql`${`{${odGroups.join(',')}}`}::text[]`;

    const steps: string[] = [];
    await db.transaction(async (tx) => {
      // Big sorts and hashes (unnested purchase logs, pairs) stay in memory instead of spilling to disk.
      await tx.execute(sql`set local work_mem = '512MB'`);
      const run = async (q: SQL) => {
        const t0 = Date.now();
        const res = await tx.execute(q);
        const s = (Date.now() - t0) / 1000;
        if (s >= 10) steps.push(`${stepLabel(q)} ${s.toFixed(0)}s`);
        return res;
      };
      // Id sets as indexed temp tables: `x = any(<long array>)` scanned the list for every unnested element.
      for (const [name, ids] of [['_core', coreIds], ['_check', checkIds], ['_talent', talentIds]] as const) {
        await run(sql.raw(`create temp table ${name} (id int primary key) on commit drop`));
        await run(sql`insert into ${sql.raw(name)} select distinct unnest(${intArray([...ids])})`);
        await run(sql.raw(`analyze ${name}`));
      }

      if (ROLE_PROFILES_ENABLED) {
        await run(sql`create temp table _dis (ability_id int, kind text, count_by text, ticks float8, vals float8[], secs float8[], primary key (ability_id, kind)) on commit drop`);
        if (dis.length) {
          await run(sql`insert into _dis select * from jsonb_to_recordset(${JSON.stringify(dis)}::jsonb)
            as x(ability_id int, kind text, count_by text, ticks float8, vals float8[], secs float8[])`);
        }
        // A per-level value at a fractional level (the average level over the game), interpolated; level 0
        // (never learned, e.g. Shard-granted) takes the mean over levels.
        await run(sql.raw(`create or replace function pg_temp.at_level(vals float8[], l float8) returns float8 language sql immutable as $$
          select case when coalesce(l, 0) <= 0 then (select avg(v) from unnest(vals) v)
            else vals[floor(c)::int] * (1 - (c - floor(c))) + vals[least(floor(c)::int + 1, cardinality(vals))] * (c - floor(c)) end
          from (select least(greatest(l, 1), cardinality(vals))::float8 as c) x $$`));
      }

      await run(sql`
        create temp table _p on commit drop as
        select g.grp, m.id as match_id, m.duration_s, m.is_parsed, (m.start_time at time zone 'UTC')::date as day,
          mp.slot, mp.account_id, mp.hero_id, mp.position, mp.is_radiant, mp.win, mp.lane_outcome,
          mp.purchase_item_ids, mp.purchase_times,
          -- STRATZ's skill order, or OpenDota's where STRATZ's is mostly missing (a hero STRATZ doesn't know
          -- yet: its ability ids come as 0, which the import drops).
          case when coalesce(cardinality(mp.skill_ability_ids), 0) < mp.level / 2 and cardinality(mp.od_skill_ability_ids) > 0
            then mp.od_skill_ability_ids else mp.skill_ability_ids end as skill_ability_ids,
          -- Core items held at the end that STRATZ's purchase list doesn't have (see STRATZ_ITEMS_*).
          (select count(*) from unnest(mp.final_items) f
            where f in (select id from _check) and not (f = any(coalesce(mp.purchase_item_ids, '{}'))))::int as stratz_missing,
          m.is_parsed as stratz_items_ok,
          -- Item timings and starting items: the group's source (see ITEM_OD_MIN_MATCHES); the STRATZ
          -- columns above stay for the pros comparison.
          case when g.grp = any(${odGrp}) then mp.od_purchase_item_ids else mp.purchase_item_ids end as item_ids,
          case when g.grp = any(${odGrp}) then mp.od_purchase_times else mp.purchase_times end as item_times,
          case when g.grp = any(${odGrp}) then coalesce(m.od_parsed, false) and mp.od_purchase_item_ids is not null else m.is_parsed end as has_items,
          mp.final_items || coalesce(mp.backpack, '{}') as end_items,
          mp.kills, mp.deaths, mp.assists, mp.hero_damage, mp.tower_damage, mp.stun_count, mp.stun_cs, mp.disable_cs, mp.slow_cs,
          (select max(x) from unnest(mp.hero_damage_per_min) x) as peak_minute_damage,
          mp.cast_ability_ids, mp.cast_enemy_hits, mp.cast_targeted, mp.cast_count, mp.cast_avg_level,
          case mp.lane
            when 'MID_LANE' then 'mid'
            when 'SAFE_LANE' then case when mp.is_radiant then 'bot' else 'top' end
            when 'OFF_LANE' then case when mp.is_radiant then 'top' else 'bot' end
          end as map_lane
        from matches m
        join patches pa on pa.id = m.patch_id
        join match_players mp on mp.match_id = m.id
        cross join lateral (values ('divine_plus'::text, m.divine_plus), ('top1000'::text, m.top1000)) as g(grp, ok)
        where g.ok and pa.major_version = ${patch} and not m.has_leaver and m.duration_s >= ${MIN_DURATION_S}`);
      await run(sql`create index on _p (match_id)`);
      // Hero-days whose STRATZ purchase lists are broken: no purchase data rather than wrong data.
      const bad = await run(sql`
        with b as (
          select hero_id, day from _p where is_parsed group by 1, 2
          having count(*) >= ${STRATZ_ITEMS_MIN_GAMES} and avg((stratz_missing >= ${STRATZ_ITEMS_MISSING})::int) > ${STRATZ_ITEMS_BAD_SHARE}
        )
        update _p p set stratz_items_ok = false,
          has_items = case when p.grp = any(${odGrp}) then p.has_items else false end
        from b where p.hero_id = b.hero_id and p.day = b.day
        returning p.hero_id, p.day`);
      const badDays = [...new Set([...bad].map((r) => `${(r as { hero_id: number }).hero_id}@${String((r as { day: unknown }).day).slice(0, 10)}`))];
      if (badDays.length) console.log(`[aggregate] ${patch}: STRATZ purchase lists broken, ignored for hero@day ${badDays.join(', ')}`);
      await run(sql`analyze _p`);

      for (const t of [aggCohortHero, aggCohortItem, aggGroupTotals, aggGroupDaily, aggHero, aggHeroDaily, aggHeroDuration, aggHeroItem, aggHeroStartSet, aggHeroSkillBuild, aggHeroSkillPath, aggHeroAbilityPoints, aggHeroProfile, aggHeroDisable, aggHeroTalent, aggHeroPair, aggLaneMatchup]) {
        await tx.delete(t).where(eq(t.patch, patch));
      }

      await run(sql`
        insert into agg_group_totals (patch, grp, matches, parsed_matches)
        select ${patch}, grp, count(distinct match_id), count(distinct match_id) filter (where is_parsed)
        from _p group by grp`);

      await run(sql`
        insert into agg_hero (patch, grp, hero_id, position, games, wins, parsed_games, lane_games, lane_wins, lane_draws)
        select ${patch}, grp, hero_id, pos, count(*), count(*) filter (where win), count(*) filter (where has_items),
          count(*) filter (where lane_outcome is not null),
          count(*) filter (where lane_outcome in ('win', 'stomp_win')),
          count(*) filter (where lane_outcome = 'draw')
        from _p p ${POS} group by grp, hero_id, pos`);

      // Bans (position-0 rows; heroes that were only banned get a row with 0 games).
      await run(sql`
        insert into agg_hero (patch, grp, hero_id, position, games, wins, parsed_games, lane_games, lane_wins, lane_draws, bans)
        select ${patch}, mm.grp, pb.hero_id, 0, 0, 0, 0, 0, 0, 0, count(*)
        from match_picks_bans pb join (select distinct grp, match_id from _p) mm on mm.match_id = pb.match_id
        where not pb.is_pick group by mm.grp, pb.hero_id
        on conflict (patch, grp, hero_id, position) do update set bans = excluded.bans`);

      await run(sql`
        insert into agg_group_daily (patch, grp, day, matches)
        select ${patch}, grp, day, count(distinct match_id) from _p group by grp, day`);

      await run(sql`
        insert into agg_hero_daily (patch, grp, hero_id, position, day, games, wins)
        select ${patch}, grp, hero_id, pos, day, count(*), count(*) filter (where win)
        from _p p ${POS} group by 1, 2, 3, 4, 5`);

      await run(sql`
        insert into agg_hero_duration (patch, grp, hero_id, position, bucket, games, wins)
        select ${patch}, grp, hero_id, pos, (duration_s / 300)::smallint, count(*), count(*) filter (where win)
        from _p p ${POS} group by 1, 2, 3, 4, 5`);

      // First purchase of each core item after the horn, bucketed into early/mid/late. Purchase lists are
      // in time order, so an item's first purchase is where array_position finds it (no de-duplicating
      // group-by; unnest in the select list, which is much cheaper than a lateral function scan).
      await run(sql`
        insert into agg_hero_item (patch, grp, hero_id, position, slot, item_id, games, wins, median_time_s)
        select ${patch}, p.grp, p.hero_id, pos,
          case when p.t <= ${EARLY_END} then 'early' when p.t <= ${MID_END} then 'mid' else 'late' end,
          p.item, count(*), count(*) filter (where p.win), percentile_disc(0.5) within group (order by p.t)
        from (
          select grp, hero_id, position, win, item_ids,
            unnest(item_ids) as item, unnest(item_times) as t, generate_subscripts(item_ids, 1) as i
          from _p where has_items
        ) p ${POS}
        where p.t > 0 and array_position(p.item_ids, p.item) = p.i and p.item in (select id from _core)
        group by 1, 2, 3, 4, 5, 6 having count(*) >= 3`);

      // Gem of True Sight is often picked up rather than bought (it drops on death), so also count who
      // ended the game holding it: slot 'held' (all games; median_time_s unused).
      const gemId = itemRows.find((i) => i.name === 'gem')?.id;
      if (gemId) await run(sql`
        insert into agg_hero_item (patch, grp, hero_id, position, slot, item_id, games, wins, median_time_s)
        select ${patch}, grp, hero_id, pos, 'held', ${gemId}, count(*), count(*) filter (where win), 0
        from _p p ${POS} where ${gemId} = any(p.end_items)
        group by 1, 2, 3, 4`);

      await run(sql`
        insert into agg_hero_start_set (patch, grp, hero_id, position, items, games, wins)
        select ${patch}, grp, hero_id, pos, s.items, count(*), count(*) filter (where win)
        from _p p ${POS}
        cross join lateral (
          select array_agg(u.item order by u.item) as items
          from unnest(p.item_ids, p.item_times) as u(item, t) where u.t <= 0
        ) s
        where p.has_items and s.items is not null
        group by 1, 2, 3, 4, 5 having count(*) >= 3`);

      await run(sql`
        insert into agg_hero_skill_build (patch, grp, hero_id, position, build, games, wins)
        select ${patch}, grp, hero_id, pos, skill_ability_ids[1:10], count(*), count(*) filter (where win)
        from _p p ${POS} where cardinality(p.skill_ability_ids) >= 10
        group by 1, 2, 3, 4, 5 having count(*) >= 3`);

      // The top build continued point by point (aggHeroSkillPath).
      await run(sql`
        create temp table _path on commit drop as
        select distinct on (grp, hero_id, position) grp, hero_id, position, build, games, wins
        from agg_hero_skill_build where patch = ${patch}
        order by grp, hero_id, position, games desc, build`);
      await run(sql`
        create temp table _sk on commit drop as
        select p.grp, p.hero_id, pos as position, p.skill_ability_ids as s, p.win
        from _p p ${POS}
        join _path t on t.grp = p.grp and t.hero_id = p.hero_id and t.position = pos
        where p.skill_ability_ids[1:10] = t.build and cardinality(p.skill_ability_ids) > 10`);
      // Games per key by number of skill points, for the share of games that got that far.
      await run(sql`
        create temp table _skn on commit drop as
        select grp, hero_id, position, cardinality(s) as points, count(*) as n from _sk group by 1, 2, 3, 4`);
      // Each step: the most common next pick among the rows still on the path, then drop the rows that left it.
      for (let k = 11; k <= maxPoints; k++) {
        await run(sql`
          with c as (
            select s.grp, s.hero_id, s.position, s.s[${k}] as a, count(*) as n, count(*) filter (where s.win) as w
            from _sk s join _path t on t.grp = s.grp and t.hero_id = s.hero_id and t.position = s.position
            where cardinality(t.build) = ${k - 1} and ${k} <= ${orderPoints} and cardinality(s.s) >= ${k}
            group by 1, 2, 3, 4
          ), best as (
            select distinct on (grp, hero_id, position) * from c order by grp, hero_id, position, n desc, a
          )
          update _path t set build = t.build || best.a, games = best.n, wins = best.w
          from best where best.grp = t.grp and best.hero_id = t.hero_id and best.position = t.position and best.n >= ${PATH_MIN_GAMES}`);
        await run(sql`
          delete from _sk s using _path t
          where t.grp = s.grp and t.hero_id = s.hero_id and t.position = s.position
            and (cardinality(t.build) < ${k} or s.s[${k}] is distinct from t.build[${k}])`);
      }
      await run(sql`
        insert into agg_hero_skill_path (patch, grp, hero_id, position, build, games, wins, eligible)
        select ${patch}, t.grp, t.hero_id, t.position, t.build, t.games, t.wins,
          (select coalesce(sum(n), 0) from _skn s where s.grp = t.grp and s.hero_id = t.hero_id and s.position = t.position
            and s.points >= cardinality(t.build))
        from _path t where cardinality(t.build) > 10`);

      await run(sql`
        insert into agg_hero_ability_points (patch, grp, hero_id, position, ability_id, avg_points_at12, games)
        -- Counted per ability first, then divided by the games: joining the game counts onto every
        -- unnested point and sorting that was 5x slower.
        with c as (
          select grp, hero_id, pos, a, count(*) as k from (
            select p.grp, p.hero_id, pos, unnest(p.skill_ability_ids[1:12]) as a
            from _p p ${POS} where cardinality(p.skill_ability_ids) >= 12
          ) x group by 1, 2, 3, 4
        ), n as (
          select p.grp, p.hero_id, pos, count(*) as n
          from _p p ${POS} where cardinality(p.skill_ability_ids) >= 12 group by 1, 2, 3
        )
        select ${patch}, c.grp, c.hero_id, c.pos, c.a, c.k::real / n.n, n.n
        from c join n on n.grp = c.grp and n.hero_id = c.hero_id and n.pos = c.pos
        where not exists (select 1 from _talent tl where tl.id = c.a)`);

      await run(sql`
        insert into agg_hero_talent (patch, grp, hero_id, position, ability_id, games, wins)
        select ${patch}, grp, hero_id, pos, a, count(*), count(*) filter (where win)
        from _p p ${POS} cross join lateral unnest(p.skill_ability_ids) as a
        where a in (select id from _talent)
        group by 1, 2, 3, 4, 5`);

      await run(sql`
        insert into agg_hero_pair (patch, grp, hero_id, other_hero_id, relation, games, wins)
        select ${patch}, a.grp, a.hero_id, b.hero_id,
          case when a.is_radiant = b.is_radiant then 'ally' else 'enemy' end,
          count(*), count(*) filter (where a.win)
        from _p a join _p b on b.match_id = a.match_id and b.grp = a.grp and b.slot <> a.slot
        group by 1, 2, 3, 4, 5`);

      if (ROLE_PROFILES_ENABLED) {
        // Role profiles (see PROFILE in @dm/shared). Disables: applications of each disabling ability on
        // enemy heroes per game, counted as its count_by says (damage hits at most 5 per cast).
        await run(sql`
          create temp table _pd on commit drop as
          select p.grp, p.match_id, p.slot, p.hero_id, p.position, d.ability_id, d.kind, a.apps,
            a.apps * pg_temp.at_level(d.vals, x.l) as value, a.apps * pg_temp.at_level(d.secs, x.l) as secs
          from _p p
          cross join lateral unnest(p.cast_ability_ids, p.cast_enemy_hits, p.cast_targeted, p.cast_count, p.cast_avg_level) as x(id, h, tg, n, l)
          join _dis d on d.ability_id = x.id
          cross join lateral (select case d.count_by
            when 'target' then x.tg::float8
            when 'cast' then x.n::float8
            else case when x.n > 0 then least(x.h / d.ticks, x.n * 5.0) else x.h / d.ticks end end as apps) a
          where p.cast_ability_ids is not null and a.apps > 0`);
        await run(sql`
          insert into agg_hero_disable (patch, grp, hero_id, position, ability_id, kind, hits, seconds, value)
          select ${patch}, grp, hero_id, pos, ability_id, kind, round(sum(apps)), sum(secs), sum(value)
          from _pd p ${POS}
          group by 1, 2, 3, 4, 5, 6`);
        // Damage relative to the median player in games of the same length (5-minute buckets).
        await run(sql`
          create temp table _ref on commit drop as
          select grp, duration_s / 300 as bucket,
            percentile_cont(0.5) within group (order by peak_minute_damage) as peak_med,
            percentile_cont(0.5) within group (order by hero_damage * 60.0 / duration_s) as dpm_med
          from _p where hero_damage is not null and peak_minute_damage is not null
          group by 1, 2`);
        await run(sql`
          insert into agg_hero_profile (patch, grp, hero_id, position, games, minutes, cast_games, cast_minutes, kills, deaths, assists,
            hero_damage, tower_damage, peak_idx, dpm_idx, disable_value, hard_disable_s)
          with d as (select grp, match_id, slot, sum(value) as value, sum(secs) as secs from _pd group by 1, 2, 3)
          select ${patch}, p.grp, p.hero_id, pos, count(*), sum(p.duration_s) / 60.0,
            count(*) filter (where p.cast_ability_ids is not null), coalesce(sum(p.duration_s) filter (where p.cast_ability_ids is not null), 0) / 60.0,
            sum(p.kills), sum(p.deaths), sum(p.assists), sum(p.hero_damage), sum(coalesce(p.tower_damage, 0)),
            coalesce(sum(coalesce(p.peak_minute_damage, 0) / nullif(r.peak_med, 0)), 0),
            coalesce(sum(p.hero_damage * 60.0 / p.duration_s / nullif(r.dpm_med, 0)), 0),
            coalesce(sum(d.value), 0), coalesce(sum(d.secs), 0)
          from _p p
          left join _ref r on r.grp = p.grp and r.bucket = p.duration_s / 300
          left join d on d.grp = p.grp and d.match_id = p.match_id and d.slot = p.slot
          ${POS}
          where p.hero_damage is not null
          group by 1, 2, 3, 4`);
      }

      // Big names vs the rest of Divine+ (parsed games only, so both cohorts have purchase data).
      await run(sql`
        create temp table _c on commit drop as
        select case when b.account_id is null then 'divine_plus' else 'big_names' end as cohort, p.*
        from _p p left join big_names b on b.account_id = p.account_id
        where p.grp = 'divine_plus' and p.is_parsed and p.stratz_items_ok`);

      await run(sql`
        insert into agg_cohort_hero (patch, cohort, hero_id, position, games, wins, players)
        select ${patch}, cohort, hero_id, pos, count(*), count(*) filter (where win), count(distinct account_id)
        from _c p ${POS} group by 1, 2, 3, 4`);

      await run(sql`
        insert into agg_cohort_item (patch, cohort, hero_id, position, item_id, games, median_time_s)
        select ${patch}, p.cohort, p.hero_id, pos, p.item, count(*), percentile_disc(0.5) within group (order by p.t)
        from (
          select cohort, hero_id, position, purchase_item_ids,
            unnest(purchase_item_ids) as item, unnest(purchase_times) as t, generate_subscripts(purchase_item_ids, 1) as i
          from _c
        ) p ${POS}
        where p.t > 0 and array_position(p.purchase_item_ids, p.item) = p.i and p.item in (select id from _core)
        group by 1, 2, 3, 4, 5`);

      await run(sql`
        insert into agg_lane_matchup (patch, grp, hero_id, position, opp_hero_id, games, lane_wins, lane_draws, wins)
        select ${patch}, p.grp, p.hero_id, pos, b.hero_id, count(*),
          count(*) filter (where p.lane_outcome in ('win', 'stomp_win')),
          count(*) filter (where p.lane_outcome = 'draw'),
          count(*) filter (where p.win)
        from _p p ${POS}
        join _p b on b.match_id = p.match_id and b.grp = p.grp and b.is_radiant <> p.is_radiant and b.map_lane = p.map_lane
        where p.is_parsed and p.map_lane is not null and p.lane_outcome is not null
        group by 1, 2, 3, 4, 5`);
    });
    await setState(db, ITEM_SOURCE_KEY, { ...((await getState<ItemSources>(db, ITEM_SOURCE_KEY)) ?? {}), [patch]: sources });
    console.log(`[aggregate] ${patch} items: ${Object.entries(sources).map(([g, s]) => `${g} ${s.source} (${s.odMatches} OpenDota matches)`).join(', ')}`);
    console.log(`[aggregate] ${patch} rebuilt in ${((Date.now() - started) / 1000).toFixed(1)}s${steps.length ? ` (slow steps: ${steps.join(', ')})` : ''}`);
    built.push(patch);
  }
  return built;
}

async function patchesNeedingRebuild(db: Db): Promise<string[]> {
  const [current] = await db.select({ v: patches.majorVersion }).from(patches).orderBy(desc(patches.releasedAt)).limit(1);
  const recent = await db.execute<{ v: string }>(sql`
    select distinct pa.major_version as v from matches m join patches pa on pa.id = m.patch_id
    where m.ingested_at > now() - interval '6 hours' or m.details_fetched_at > now() - interval '6 hours'`);
  return [...new Set([current?.v, ...[...recent].map((r) => r.v)].filter((v): v is string => !!v))];
}

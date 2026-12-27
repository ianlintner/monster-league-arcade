/** Shot, pass, check and save resolution plus loose-puck physics. */
import { defendSign } from './cpu';
import {
  CHECK_RADIUS,
  FRICTION,
  PASS_SPEED,
  PICKUP_DISTANCE,
  PUCK_SPEED,
  SAVE_RADIUS,
  emit,
  findSkater,
  roll,
} from './internal';
import {
  BOX_X,
  BOX_Y,
  GOAL_LINE_X,
  boardsBounce,
  clamp,
  confineSkater,
  distanceToSegment,
  endWallBounce,
  goalScorer,
  hitPost,
  length,
  unit,
} from './rink';
import type { MatchState, Skater, TeamId } from './types';
import {
  CARNAGE_LIMIT,
  CELEBRATION_SECONDS,
  PENALTY_BOX_SECONDS,
  PENALTY_STOP_SECONDS,
  RINK,
  TICK,
  otherTeam,
} from './types';

/** End the match for good. Emits the required match_end event exactly once. */
export function endMatch(
  state: MatchState,
  reason: 'SCORE' | 'TIE' | 'CARNAGE' | 'SHOOTOUT',
): void {
  const h = state.stats.goals.home;
  const a = state.stats.goals.away;
  state.phase = 'MATCH_END';
  state.phaseDelay = 0;
  if (reason === 'CARNAGE') {
    // The opponent of the team that ran out of rope takes the point.
    state.winner = state.fatigueTeam ? otherTeam(state.fatigueTeam) : null;
    state.endReason = 'CARNAGE';
  } else if (reason === 'SHOOTOUT') {
    state.winner =
      (state.shootout?.home ?? 0) === (state.shootout?.away ?? 0)
        ? null
        : (state.shootout?.home ?? 0) > (state.shootout?.away ?? 0)
          ? 'home'
          : 'away';
    state.endReason = state.winner ? 'SHOOTOUT' : 'TIE';
  } else {
    state.winner = h === a ? null : h > a ? 'home' : 'away';
    state.endReason = h === a ? 'TIE' : 'SCORE';
  }
  emit(state, { kind: 'match_end', detail: `${h}-${a}` });
}

/** Award a goal: stop the clock, hold the celebration, hand the face-off to the victim. */
export function awardGoal(state: MatchState, scorer: TeamId, player?: string): void {
  state.stats.goals[scorer] += 1;
  state.faceoffTeam = otherTeam(scorer);
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.shotActive = false;
  state.puck.vx = 0;
  state.puck.vy = 0;
  // A goal that lands right on the horn ends the period after the celebration.
  state.afterStoppage = state.clock <= 0 ? 'PERIOD_END' : 'FACEOFF';
  state.phase = 'GOAL';
  state.phaseDelay = CELEBRATION_SECONDS;
  state.sinceAction = 0;
  emit(state, { kind: 'goal', team: scorer, player, detail: `period ${state.period}` });
}

/** Clamp a launch point to the rink: inside the boards and in front of both goal lines. */
function launchPoint(x: number, y: number): { x: number; y: number } {
  const maxY = RINK.width / 2 - RINK.puckRadius;
  return {
    x: x < -GOAL_LINE_X ? -GOAL_LINE_X : x > GOAL_LINE_X ? GOAL_LINE_X : x,
    y: y < -maxY ? -maxY : y > maxY ? maxY : y,
  };
}

export function shoot(state: MatchState, shooter: Skater, powered: boolean): void {
  const dir = defendSign(shooter.team) * -1;
  // The shooter picks a spot in the mouth; accuracy is the shooter's own lateral
  // error (a CPU tier's aim jitter or a human's zero), so a skilled CPU picks corners.
  const half = RINK.netHalfWidth - RINK.puckRadius - 1.1;
  const targetY = clamp((roll(state) - 0.5) * 2 * half + shooter.aimOffset, -half, half);
  const aim = unit(dir * (RINK.length / 2 - shooter.x * dir), targetY - shooter.y);
  const speed = PUCK_SPEED * (powered ? 1.18 : 1);
  const p = launchPoint(shooter.x + aim.x * 3, shooter.y + aim.y * 3);
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.x = p.x;
  state.puck.y = p.y;
  state.puck.vx = aim.x * speed;
  state.puck.vy = aim.y * speed;
  state.puck.lastTouch = shooter.team;
  state.puck.shotActive = true;
  state.puck.postCooldown = 0;
  state.puck.shotId = ++state.shotSerial;
  state.stats.shots[shooter.team] += 1;
  state.sinceAction = 0;
  emit(state, { kind: 'shot', team: shooter.team, player: shooter.id });
}

export function passPuck(state: MatchState, passer: Skater): void {
  const dir = defendSign(passer.team) * -1;
  const mates = state.players.filter(
    (p) => p.team === passer.team && p.role < 3 && p.id !== passer.id && p.penaltyBox <= 0,
  );
  if (mates.length === 0) return;
  // Farthest teammate up-ice from the passer is the target.
  const mate = mates.sort((a, b) => b.x * dir - a.x * dir)[0]!;
  const lead = 0.38;
  const aim = unit(mate.x + mate.vx * lead - passer.x, mate.y + mate.vy * lead - passer.y);
  const p = launchPoint(passer.x + aim.x * 3, passer.y + aim.y * 3);
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.x = p.x;
  state.puck.y = p.y;
  state.puck.vx = aim.x * PASS_SPEED;
  state.puck.vy = aim.y * PASS_SPEED;
  state.puck.lastTouch = passer.team;
  state.puck.shotActive = false;
  state.sinceAction = 0;
  emit(state, { kind: 'pass', team: passer.team, player: passer.id });
}

/** Best legal target for a hit: on the ice, not cooling down, inside the 4.4 ft reach.
 *  A boxed opponent or one still staggering is skipped in favour of another target. */
export function checkTarget(state: MatchState, checker: Skater): Skater | undefined {
  const targets = state.players
    .filter(
      (p) =>
        p.team !== checker.team &&
        p.role < 3 &&
        p.penaltyBox <= 0 &&
        p.cooldown <= 0 &&
        length(p.x - checker.x, p.y - checker.y) < CHECK_RADIUS,
    )
    .sort((a, b) => {
      const ac = a.id === state.puck.carrier ? 0 : 1;
      const bc = b.id === state.puck.carrier ? 0 : 1;
      if (ac !== bc) return ac - bc;
      return length(a.x - checker.x, a.y - checker.y) - length(b.x - checker.x, b.y - checker.y);
    });
  return targets[0];
}

/** A legal, in-range body check. Returns the victim or undefined when the hit misses. */
export function checkBody(state: MatchState, checker: Skater): Skater | undefined {
  const enemy = checkTarget(state, checker);
  if (!enemy) return undefined;
  checker.cooldown = 1.4;
  enemy.cooldown = 1.2;
  const dir = unit(enemy.x - checker.x, enemy.y - checker.y);
  enemy.x += dir.x * 2.5;
  enemy.y += dir.y * 2.5;
  confineSkater(enemy);
  state.stats.checks[checker.team] += 1;
  state.sinceAction = 0;
  emit(state, { kind: 'check', team: checker.team, player: checker.id, detail: enemy.id });
  if (state.puck.carrier === enemy.id) {
    state.puck.state = 'LOOSE';
    state.puck.carrier = null;
    state.puck.shotActive = false;
    state.puck.vx = dir.x * PASS_SPEED * 0.55;
    state.puck.vy = dir.y * PASS_SPEED * 0.55;
  }
  // Comic-book carnage: the odd roughing call on a team's 22nd check (the victim sits
  // for 20 s), plus the occasional cheap shot that runs the checker to the box. Only
  // the checker's team is charged, and a team's own 6th penalty (CARNAGE_LIMIT) ends
  // the match with the opponent taking the point.
  const cheap = roll(state) < 0.03;
  if (state.stats.checks[checker.team] % 22 === 0 || cheap) {
    const boxed = cheap ? checker : enemy;
    boxed.penaltyBox = PENALTY_BOX_SECONDS;
    boxed.vx = 0;
    boxed.vy = 0;
    boxed.x = boxed.team === 'home' ? BOX_X : -BOX_X;
    boxed.y = BOX_Y(boxed.team);
    if (state.puck.carrier === boxed.id) {
      state.puck.state = 'LOOSE';
      state.puck.carrier = null;
      state.puck.shotActive = false;
      state.puck.vx = 0;
      state.puck.vy = 0;
    }
    state.stats.penalties[checker.team] += 1;
    emit(state, {
      kind: 'penalty',
      team: checker.team,
      player: boxed.id,
      detail: cheap ? 'cheap shot' : 'roughing',
    });
    if (state.phase === 'PLAY') {
      state.faceoffTeam = boxed.team;
      state.afterStoppage = state.clock <= 0 ? 'PERIOD_END' : 'FACEOFF';
      state.phase = 'PENALTY';
      state.phaseDelay = PENALTY_STOP_SECONDS;
      state.sinceAction = 0;
    }
    if (state.stats.penalties[checker.team] >= CARNAGE_LIMIT) {
      // Comic-book carnage is the forfeit at the horn: the team that runs out of
      // penalty rope has played short, but the match still plays all three periods
      // (the forfeit is settled in endPeriod) so the 3 x 60s clock and the 4-minute
      // floor are never cut short.
      state.fatigueTeam = checker.team;
    }
  }
  return enemy;
}

/** A save ends the shot: the rebound travels away from the net, never into it. */
export function goalieSave(state: MatchState, g: Skater): boolean {
  const puck = state.puck;
  if (g.cooldown > 0 || g.penaltyBox > 0) return false;
  if (!puck.shotActive || puck.shotId === state.lastSavedShot) return false;
  if (Math.abs(g.x - puck.x) > SAVE_RADIUS) return false;
  // A goalie only covers the mouth: a shot aimed inside the posts that beats the
  // goalie's position is a goal, and a shot outside the mouth is a post or a miss.
  const towardNet = (puck.vx > 0 ? 1 : -1) === defendSign(g.team);
  if (!towardNet) return false;
  // Shot placement is the whole game: a goalie covers the mouth only and can only
  // reach so far; a shot inside the posts that clears the stick is a goal.
  if (Math.abs(puck.y) > RINK.netHalfWidth) return false;
  const reach = 3.4;
  if (Math.abs(g.y - puck.y) > reach) return false;
  const chance = 0.5 - Math.abs(g.y - puck.y) * 0.1;
  if (roll(state) > Math.min(0.92, chance)) return false;
  const out = defendSign(g.team) * -1;
  puck.state = 'LOOSE';
  puck.carrier = null;
  puck.x = g.x + out * 2;
  puck.y = g.y;
  puck.vx = out * 20;
  puck.vy = (roll(state) - 0.5) * 18;
  puck.lastTouch = g.team;
  state.stats.saves[g.team] += 1;
  state.lastSavedShot = puck.shotId;
  puck.shotActive = false;
  g.cooldown = 0.6;
  state.sinceAction = 0;
  emit(state, { kind: 'save', team: g.team, player: g.id });
  return true;
}

/** True when the puck actually changed position this tick: live play, not dead time. */
function moved(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return Math.abs(a.x - b.x) > 0.01 || Math.abs(a.y - b.y) > 0.01;
}

function resolveCarried(state: MatchState): void {
  const puck = state.puck;
  puck.shotActive = false;
  const carrier = findSkater(state, puck.carrier);
  if (!carrier || carrier.role === 3 || carrier.penaltyBox > 0) {
    puck.state = 'LOOSE';
    puck.carrier = null;
    return;
  }
  const ahead = defendSign(carrier.team) * -1;
  // The puck rides in front of the carrier. It scores only when the carry point moves
  // across the goal line from the front, inside the mouth: a carrier already behind
  // the net who skates sideways or back into the mouth has not carried it in. The
  // carried puck is clamped to the end wall (not the goal line) so its previous
  // position stays honest: a puck sitting beyond the line is behind the net.
  const nx = carrier.x + ahead * 2.6;
  const ny = carrier.y;
  const prev = { x: puck.x, y: puck.y };
  const scored = goalScorer(prev.x, nx, ny);
  if (scored) {
    puck.x = nx;
    puck.y = ny;
    puck.lastTouch = carrier.team;
    state.stats.possessionTicks[carrier.team] += 1;
    awardGoal(state, scored, carrier.id);
    return;
  }
  const maxX = RINK.length / 2 - RINK.puckRadius;
  puck.x = nx < -maxX ? -maxX : nx > maxX ? maxX : nx;
  puck.y =
    ny < -(RINK.width / 2 - RINK.puckRadius)
      ? -(RINK.width / 2 - RINK.puckRadius)
      : ny > RINK.width / 2 - RINK.puckRadius
        ? RINK.width / 2 - RINK.puckRadius
        : ny;
  puck.vx = carrier.vx;
  puck.vy = carrier.vy;
  puck.lastTouch = carrier.team;
  state.stats.possessionTicks[carrier.team] += 1;
  if (moved(prev, puck)) state.sinceAction = 0;
}

/** One tick of puck physics: integrate, then resolve save / goal mouth / post / boards. */
export function advancePuck(state: MatchState): void {
  const puck = state.puck;
  // The post cooldown is wall-clock sim time: it must expire on its own, whether the
  // puck is loose or carried, or every post contact after the first is ignored.
  puck.postCooldown = Math.max(0, puck.postCooldown - TICK);
  if (puck.state === 'CARRIED') {
    resolveCarried(state);
    return;
  }
  const prev = { x: puck.x, y: puck.y };
  puck.x += puck.vx * TICK;
  puck.y += puck.vy * TICK;
  puck.vx *= FRICTION;
  puck.vy *= FRICTION;
  if (moved(prev, puck)) state.sinceAction = 0;

  // A save takes precedence at the net, then the goal mouth (net wins over the post
  // band at the exact mouth edge), then the post, then the boards.
  const goalies = state.players.filter((p) => p.role === 3 && p.penaltyBox <= 0);
  if (goalies.some((g) => goalieSave(state, g))) return;

  const scored = goalScorer(prev.x, puck.x, puck.y);
  if (scored) {
    awardGoal(state, scored, puck.lastTouch ?? undefined);
    return;
  }
  // A post only fires for a puck actually arriving at the goal line; a puck that
  // just sits in the post band cannot retrigger it.
  const arriving = Math.sign(prev.x) !== Math.sign(puck.x) || Math.abs(puck.x) >= Math.abs(prev.x);
  if (puck.postCooldown <= 0 && arriving && hitPost(puck.x, puck.y)) {
    puck.vx = -puck.vx * 0.8;
    puck.vy = -puck.vy * 0.8;
    puck.postCooldown = 0.4;
    emit(state, { kind: 'post', detail: puck.lastTouch ?? undefined });
    return;
  }
  const bounced = boardsBounce(puck, puck, RINK.puckRadius);
  const endBounced = endWallBounce(puck, puck, RINK.puckRadius);
  if (bounced || endBounced) {
    emit(state, { kind: 'board_rebound', detail: puck.lastTouch ?? undefined });
  }

  // Pickup: close enough to reach, or in the path of a fast pass.
  const speed = length(puck.vx, puck.vy);
  const pickable = state.players
    .filter((p) => p.role < 3 && p.penaltyBox <= 0 && p.cooldown <= 0)
    .filter((p) => {
      if (length(p.x - puck.x, p.y - puck.y) < PICKUP_DISTANCE) return true;
      if (speed < PASS_SPEED * 0.8) return false;
      const ahead = { x: puck.x + (puck.vx / speed) * 3, y: puck.y + (puck.vy / speed) * 3 };
      return distanceToSegment(p, prev, ahead) < PICKUP_DISTANCE * 0.7;
    })
    .sort((a, b) => length(a.x - puck.x, a.y - puck.y) - length(b.x - puck.x, b.y - puck.y));
  const taker = pickable[0];
  if (taker) {
    puck.state = 'CARRIED';
    puck.carrier = taker.id;
    puck.shotActive = false;
    puck.lastTouch = taker.team;
    puck.x = taker.x;
    puck.y = taker.y;
    state.sinceAction = 0;
  } else if (speed > 1) {
    state.sinceAction = 0;
  }
}

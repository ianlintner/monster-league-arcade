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
  roll,
} from './internal';
import {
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
import type { MatchState, Skater } from './types';
import {
  CARNAGE_LIMIT,
  CELEBRATION_SECONDS,
  PENALTY_BOX_SECONDS,
  RINK,
  TICK,
  otherTeam,
} from './types';

export function shoot(state: MatchState, shooter: Skater, powered: boolean): void {
  const dir = defendSign(shooter.team) * -1;
  const targetY = (roll(state) - 0.5) * 2 * RINK.netHalfWidth * (powered ? 0.8 : 1.1);
  const aim = unit(dir * (RINK.length / 2 - shooter.x * dir), targetY - shooter.y);
  const speed = PUCK_SPEED * (powered ? 1.18 : 1);
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.x = shooter.x + aim.x * 3;
  state.puck.y = shooter.y + aim.y * 3;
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
  const mate = mates.sort((a, b) => (b.x - a.x) * dir)[0]!;
  const lead = 0.38;
  const aim = unit(mate.x + mate.vx * lead - passer.x, mate.y + mate.vy * lead - passer.y);
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.x = passer.x + aim.x * 3;
  state.puck.y = passer.y + aim.y * 3;
  state.puck.vx = aim.x * PASS_SPEED;
  state.puck.vy = aim.y * PASS_SPEED;
  state.puck.lastTouch = passer.team;
  state.puck.shotActive = false;
  state.sinceAction = 0;
  emit(state, { kind: 'pass', team: passer.team, player: passer.id });
}

export function checkBody(state: MatchState, checker: Skater): void {
  const enemy = state.players.find(
    (p) =>
      p.team !== checker.team &&
      p.role < 3 &&
      length(p.x - checker.x, p.y - checker.y) < CHECK_RADIUS,
  );
  if (!enemy || enemy.cooldown > 0) return;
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
  // Comic-book carnage: every 5th check draws a penalty, plus a rare cheap shot.
  const cheap = roll(state) < 0.035;
  if (state.stats.checks[checker.team] % 5 === 0 || cheap) {
    const boxed = cheap ? checker : enemy;
    boxed.penaltyBox = PENALTY_BOX_SECONDS;
    state.stats.penalties[checker.team] += 1;
    emit(state, {
      kind: 'penalty',
      team: checker.team,
      player: boxed.id,
      detail: cheap ? 'cheap shot' : 'roughing',
    });
    if (state.stats.penalties[checker.team] >= CARNAGE_LIMIT) {
      state.winner = otherTeam(checker.team);
      state.endReason = 'CARNAGE';
      state.phase = 'MATCH_END';
    }
  }
}

function goalieSave(state: MatchState, g: Skater): boolean {
  if (g.cooldown > 0) return false;
  // Only a puck still on a shot can produce a save, and only one save per shot.
  if (!state.puck.shotActive || state.puck.shotId === state.lastSavedShot) return false;
  if (Math.abs(g.x - state.puck.x) > SAVE_RADIUS) return false;
  if (Math.abs(g.y - state.puck.y) > SAVE_RADIUS * 0.85) return false;
  // Only shots travelling toward this net can be saved.
  const towardNet = (state.puck.vx > 0 ? 1 : -1) === defendSign(g.team);
  if (!towardNet) return false;
  const puckSpeed = length(state.puck.vx, state.puck.vy);
  const chance = clamp(
    0.8 + (SAVE_RADIUS - Math.abs(g.y - state.puck.y)) * 0.04 - puckSpeed / 600,
    0.45,
    0.97,
  );
  if (roll(state) > chance) return false;
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.x = clamp(
    g.x + defendSign(g.team) * 2,
    -(RINK.length / 2 - RINK.puckRadius),
    RINK.length / 2 - RINK.puckRadius,
  );
  state.puck.y = g.y;
  state.puck.vx = defendSign(g.team) * 20;
  state.puck.vy = (roll(state) - 0.5) * 18;
  state.stats.saves[g.team] += 1;
  state.lastSavedShot = state.puck.shotId;
  state.puck.shotActive = false;
  g.cooldown = 0.6;
  state.sinceAction = 0;
  emit(state, { kind: 'save', team: g.team, player: g.id });
  return true;
}

export function advancePuck(state: MatchState): void {
  const puck = state.puck;
  if (puck.state === 'CARRIED') {
    puck.shotActive = false;
    const carrier = state.players.find((p) => p.id === puck.carrier);
    if (!carrier) {
      puck.state = 'LOOSE';
      puck.carrier = null;
      return;
    }
    // Puck rides slightly in front of the carrier, always inside the boards.
    const ahead = defendSign(carrier.team) * -1;
    puck.x = carrier.x + ahead * 2.6;
    puck.y = carrier.y;
    puck.vx = carrier.vx;
    puck.vy = carrier.vy;
    state.stats.possessionTicks[carrier.team] += 1;
    const scored = goalScorer(puck.x, puck.y);
    if (scored) {
      state.stats.goals[scored] += 1;
      state.faceoffTeam = otherTeam(scored);
      state.phase = 'GOAL';
      state.phaseDelay = CELEBRATION_SECONDS;
      state.sinceAction = 0;
      emit(state, {
        kind: 'goal',
        team: scored,
        player: carrier.id,
        detail: `period ${state.period}`,
      });
      puck.x = clamp(puck.x, -RINK.length / 2, RINK.length / 2);
    }
    return;
  }
  const prev = { x: puck.x, y: puck.y };
  puck.x += puck.vx * TICK;
  puck.y += puck.vy * TICK;
  puck.vx *= FRICTION;
  puck.vy *= FRICTION;

  // Goalie saves take precedence at the net.
  const goalies = state.players.filter((p) => p.role === 3 && p.penaltyBox <= 0);
  if (goalies.some((g) => goalieSave(state, g))) return;

  if (hitPost(puck.x, puck.y) && puck.postCooldown <= 0) {
    puck.vx = -puck.vx * 0.8;
    puck.vy = -puck.vy * 0.8;
    puck.postCooldown = 0.4;
    state.sinceAction = 0;
    emit(state, { kind: 'post', detail: puck.lastTouch ?? undefined });
  }
  if (boardsBounce(puck, puck, RINK.puckRadius) || endWallBounce(puck, puck, RINK.puckRadius)) {
    state.sinceAction = 0;
    emit(state, { kind: 'board_rebound', detail: puck.lastTouch ?? undefined });
  }
  const scored = goalScorer(puck.x, puck.y);
  if (scored && Math.abs(prev.x) < RINK.length / 2 - RINK.goalLine / 2) {
    state.stats.goals[scored] += 1;
    state.faceoffTeam = otherTeam(scored);
    state.phase = 'GOAL';
    state.phaseDelay = CELEBRATION_SECONDS;
    state.sinceAction = 0;
    emit(state, { kind: 'goal', team: scored, detail: `period ${state.period}` });
    return;
  }

  // Loose puck pickup: players near it or in the path of a fast pass can take it.
  const candidates = state.players
    .filter((p) => p.role < 3 && p.penaltyBox <= 0 && p.cooldown <= 0)
    .filter((p) => {
      if (length(p.x - puck.x, p.y - puck.y) < PICKUP_DISTANCE) return true;
      const speed = length(puck.vx, puck.vy);
      if (speed < PASS_SPEED * 0.8) return false;
      const ahead = { x: puck.x + (puck.vx / speed) * 3, y: puck.y + (puck.vy / speed) * 3 };
      return distanceToSegment(p, prev, ahead) < PICKUP_DISTANCE * 0.7;
    })
    .sort((a, b) => length(a.x - puck.x, a.y - puck.y) - length(b.x - puck.x, b.y - puck.y));
  const taker = candidates[0];
  if (taker) {
    puck.state = 'CARRIED';
    puck.carrier = taker.id;
    puck.shotActive = false;
    puck.lastTouch = taker.team;
    puck.x = taker.x;
    puck.y = taker.y;
    state.sinceAction = 0;
  }
}

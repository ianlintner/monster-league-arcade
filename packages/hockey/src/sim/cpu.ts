/** Difficulty-tuned CPU controller. Pure: reads state, returns the same intent shape as a human. */
import { RINK } from './types';
import type { CpuLevel, InputFrame, MatchState, Skater, TeamId, Vec } from './types';
import { clamp, length, unit } from './rink';

export interface CpuProfile {
  /** Max move speed multiplier and reaction jitter. */
  speed: number;
  accuracy: number;
  shootRange: number;
  checkRange: number;
  /** Probability per decision window of using turbo / looking for a pass. */
  turboBias: number;
  passBias: number;
  /** How tightly goalies track the puck (1 = perfect). */
  goalieSkill: number;
  /** Reaction delay in ticks; easy reacts slowly, nasty barely at all. */
  reaction: number;
}

export const CPU_PROFILES: Record<CpuLevel, CpuProfile> = {
  easy: {
    speed: 0.55,
    accuracy: 0.25,
    shootRange: 34,
    checkRange: 3.0,
    turboBias: 0.04,
    passBias: 0.06,
    goalieSkill: 0.25,
    reaction: 38,
  },
  normal: {
    speed: 0.86,
    accuracy: 0.68,
    shootRange: 58,
    checkRange: 4.4,
    turboBias: 0.28,
    passBias: 0.28,
    goalieSkill: 0.72,
    reaction: 10,
  },
  nasty: {
    speed: 0.94,
    accuracy: 0.98,
    shootRange: 58,
    checkRange: 4.4,
    turboBias: 0.28,
    passBias: 0.28,
    goalieSkill: 0.85,
    reaction: 10,
  },
};

/** Defending x direction: home defends -x, away defends +x. */
export function defendSign(team: TeamId): number {
  return team === 'home' ? -1 : 1;
}
export function attackDir(team: TeamId): number {
  return -defendSign(team);
}

function carrier(state: MatchState, team: TeamId): Skater | undefined {
  return state.players.find((p) => p.id === state.puck.carrier && p.team === team);
}

function teammateAhead(state: MatchState, self: Skater): Skater | undefined {
  const dir = attackDir(self.team);
  return state.players
    .filter((p) => p.team === self.team && p.role < 3 && p.id !== self.id && p.penaltyBox <= 0)
    .sort((a, b) => (b.x - a.x) * dir)[0];
}

/** Skater's preferred chase/target point. */
function targetFor(state: MatchState, p: Skater, profile: CpuProfile): Vec {
  const puck = state.puck;
  const dir = attackDir(p.team);
  if (p.role === 3) {
    // Goalie tracks the puck between the posts, leading fast shots to the net.
    const goalX = defendSign(p.team) * (RINK.length / 2 - RINK.goalLine / 2 - 2);
    const headingHome =
      puck.vx !== 0 && Math.sign(puck.vx) === defendSign(p.team) && puck.state === 'LOOSE';
    const projectedY = headingHome ? puck.y + (puck.vy * (goalX - puck.x)) / puck.vx : puck.y;
    const wantY = Math.max(
      -RINK.netHalfWidth,
      Math.min(RINK.netHalfWidth, projectedY * profile.goalieSkill),
    );
    return { x: goalX, y: wantY };
  }
  const owner = puck.carrier ? state.players.find((s) => s.id === puck.carrier) : undefined;
  if (owner && owner.team === p.team) {
    // Off-puck skaters cut toward the attacking net for a return pass.
    const lateral = p.y + (p.role === 1 ? -1 : 1) * 10;
    return {
      x: clamp(owner.x + dir * 22, -RINK.length / 2 + 20, RINK.length / 2 - 20),
      y: Math.max(-RINK.width / 2 + 5, Math.min(RINK.width / 2 - 5, lateral)),
    };
  }
  if (owner && owner.team !== p.team) {
    // One forechecker pressures the carrier; others cover the passing lane home.
    const closest = state.players
      .filter((s) => s.team === p.team && s.role < 3 && s.penaltyBox <= 0)
      .sort(
        (a, b) => length(a.x - owner.x, a.y - owner.y) - length(b.x - owner.x, b.y - owner.y),
      )[0];
    if (closest?.id !== p.id) {
      return {
        x: (owner.x + defendSign(p.team) * (RINK.length / 2 - 22)) / 2,
        y: p.y * 0.6 + owner.y * 0.4,
      };
    }
  }
  return { x: puck.x, y: puck.y };
}

/**
 * Build a CPU input frame. Decisions use only state and tick, so identical
 * state/tick pairs always yield the same intent (no hidden RNG or wall clock).
 */
export function cpuInput(state: MatchState, team: TeamId, level: CpuLevel): InputFrame {
  const profile = CPU_PROFILES[level];
  const empty: InputFrame = { move: {} };
  if (state.phase !== 'PLAY') return empty;
  const mine = state.players.filter(
    (p) => p.team === team && p.role < 3 && p.penaltyBox <= 0 && p.cooldown <= 0,
  );
  if (mine.length === 0) return empty;
  const self = carrier(state, team) ?? mine[0]!;
  const target = targetFor(state, self, profile);
  const dir = attackDir(team);
  const frame: InputFrame = {
    move: {},
    pass: undefined,
    shoot: undefined,
    check: undefined,
    turbo: undefined,
  };

  // Movement is continuous; only discrete actions are reaction-gated.
  for (const p of mine) {
    const goal = p.id === self.id ? target : targetFor(state, p, profile);
    const v = unit(goal.x - p.x, goal.y - p.y);
    frame.move[p.id] = { x: v.x * profile.speed, y: v.y * profile.speed };
  }
  const goalie = state.players.find((p) => p.team === team && p.role === 3);
  if (goalie) {
    const g = targetFor(state, goalie, profile);
    frame.move[goalie.id] = { x: g.x - goalie.x, y: g.y - goalie.y };
  }
  if (state.ticks % Math.max(1, profile.reaction) !== 0) return frame;

  if (self.id === state.puck.carrier) {
    const distance = RINK.length / 2 - self.x * dir;
    // Aim jitter shrinks with accuracy: easy sprays shots, nasty picks corners.
    const aimNoise = (1 - profile.accuracy) * 10;
    const jitter = ((state.ticks * 31 + team.length * 17) % 21) / 20 - 0.5;
    const targetY = jitter * 2 * aimNoise;
    const aim = unit(dir * distance, targetY - self.y);
    if (distance < profile.shootRange && Math.abs(aim.y) < 0.85) {
      frame.shoot = team;
      if (state.ticks % 97 === 0) frame.turbo = team;
    } else {
      const mate = teammateAhead(state, self);
      if (mate && (state.rngState * 100) % 10 < profile.passBias * 4) frame.pass = team;
      else if ((state.ticks % 83) / 83 < profile.turboBias / 2) frame.turbo = team;
    }
  } else if (state.puck.state === 'LOOSE') {
    if (length(target.x - self.x, target.y - self.y) < 4) frame.shoot = team;
  } else {
    const enemy = state.players.find((p) => p.id === state.puck.carrier && p.team !== team);
    if (enemy && length(enemy.x - self.x, enemy.y - self.y) < profile.checkRange)
      frame.check = team;
  }
  return frame;
}

/** Difficulty-tuned CPU controller. Pure: reads state, returns the same intent shape as a human. */
import { CHECK_RADIUS, CONTACT_DISTANCE } from './internal';
import { RINK } from './types';
import type { CpuLevel, InputFrame, MatchState, Skater, TeamId, Vec } from './types';
import { GOAL_LINE_X, clamp, length, unit } from './rink';

export interface CpuProfile {
  /** Max move speed multiplier and reaction jitter. */
  speed: number;
  accuracy: number;
  shootRange: number;
  /** Reach the CPU is willing to try a check from; capped by the sim's CHECK_RADIUS. */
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
    shootRange: 30,
    checkRange: 3.0,
    turboBias: 0.04,
    passBias: 0.06,
    goalieSkill: 0.25,
    reaction: 38,
  },
  normal: {
    speed: 0.86,
    accuracy: 0.68,
    shootRange: 46,
    checkRange: CHECK_RADIUS,
    turboBias: 0.28,
    passBias: 0.28,
    goalieSkill: 0.72,
    reaction: 10,
  },
  nasty: {
    speed: 0.94,
    accuracy: 0.98,
    shootRange: 50,
    checkRange: CHECK_RADIUS,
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
 * Two skaters leaning on each other head-on would stand there until the whistle, so the
 * carrier slips round the opponent, on the side away from the boards.
 */
function aroundBlocker(state: MatchState, p: Skater, way: Vec): Vec {
  const blocker = state.players.find((other) => {
    if (other.team === p.team || other.penaltyBox > 0) return false;
    const far = length(other.x - p.x, other.y - p.y);
    const ahead = (other.x - p.x) * way.x + (other.y - p.y) * way.y;
    return far <= CONTACT_DISTANCE + 0.2 && ahead > far * 0.8;
  });
  if (!blocker) return way;
  const to = unit(blocker.x - p.x, blocker.y - p.y);
  const side = Math.sign(to.x || 1) * (p.y > 0 ? -1 : 1);
  return unit(way.x * 0.3 - to.y * side, way.y * 0.3 + to.x * side);
}

/**
 * Build a CPU input frame. Decisions use only state and tick, so identical
 * state/tick pairs always yield the same intent (no hidden RNG or wall clock).
 * Every order is a skater id from the CPU's own team: `shoot`/`pass` name the
 * carrier, `check` names the checking skater, `turbo` names whoever is driving.
 * `reserved` marks skaters a human is driving this tick: the CPU leaves them
 * alone, both for movement and for orders.
 */
export function cpuInput(
  state: MatchState,
  team: TeamId,
  level: CpuLevel,
  reserved?: ReadonlySet<string>,
): InputFrame {
  const profile = CPU_PROFILES[level];
  const empty: InputFrame = { move: {} };
  if (state.phase !== 'PLAY') return empty;
  const free = (p: Skater): boolean => !reserved?.has(p.id);
  const mine = state.players.filter(
    (p) => p.team === team && p.role < 3 && p.penaltyBox <= 0 && p.cooldown <= 0 && free(p),
  );
  const goalie = state.players.find((p) => p.team === team && p.role === 3 && free(p));
  const frame: InputFrame = { move: {}, shoot: [], pass: [], check: [], turbo: [] };

  // Movement is continuous; only discrete actions are reaction-gated.
  for (const p of [...mine, ...(goalie && goalie.penaltyBox <= 0 ? [goalie] : [])]) {
    const goal = targetFor(state, p, profile);
    const way = unit(goal.x - p.x, goal.y - p.y);
    const v = p.id === state.puck.carrier ? aroundBlocker(state, p, way) : way;
    frame.move[p.id] = { x: v.x * profile.speed, y: v.y * profile.speed };
  }
  if (mine.length === 0) return frame;
  const holder = carrier(state, team);
  const self = holder && free(holder) ? holder : mine[0]!;
  if (state.ticks % Math.max(1, profile.reaction) !== 0) return frame;

  const mate = teammateAhead(state, self);
  if (self.id === state.puck.carrier) {
    const dir = attackDir(team);
    const distance = RINK.length / 2 - self.x * dir;
    // The aim error is baked into the shooter at decision time: an accurate tier
    // puts the puck inside the posts, an easy tier sprays it wide of the crease.
    const jitter = ((state.ticks * 31 + team.length * 17) % 21) / 20 - 0.5;
    self.aimOffset = jitter * 2 * (1 - profile.accuracy) * RINK.netHalfWidth * 1.6;
    // From behind the goal line there is nothing to hit: skate out in front first.
    const inFront = state.puck.x * dir < GOAL_LINE_X;
    if (distance < profile.shootRange && inFront) {
      frame.shoot!.push(self.id);
      if (state.ticks % 97 === 0) frame.turbo!.push(self.id);
    } else if (mate && (state.ticks + team.length * 13) % 47 < profile.passBias * 4) {
      // Reaction-gated decisions come every `reaction` ticks, so a pass comes
      // along every few dozen decisions for a normal tier.
      frame.pass!.push(self.id);
    } else if ((state.ticks % 83) / 83 < profile.turboBias / 2) {
      frame.turbo!.push(self.id);
    }
  } else if (state.puck.state === 'LOOSE') {
    const nearest = mine.find((p) => length(p.x - state.puck.x, p.y - state.puck.y) < 4);
    if (nearest) {
      nearest.aimOffset = 0;
      frame.shoot!.push(nearest.id);
    }
  } else {
    const enemy = state.players.find((p) => p.id === state.puck.carrier && p.team !== team);
    if (enemy) {
      const hitter = mine
        .filter((p) => length(p.x - enemy.x, p.y - enemy.y) < profile.checkRange)
        .sort(
          (a, b) => length(a.x - enemy.x, a.y - enemy.y) - length(b.x - enemy.x, b.y - enemy.y),
        )[0];
      if (hitter) frame.check!.push(hitter.id);
    }
  }
  return frame;
}

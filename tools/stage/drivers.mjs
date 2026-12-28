/**
 * Players for the recorder: they look at the running match and press real keys, like a person.
 *
 * `look` reads the match, `act` presses keys, about twenty times a second.
 */
/* global window */

const KEYS = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  A: 'KeyJ',
  B: 'KeyK',
  C: 'KeyL',
};

/** Two thumbs: the stick stays where it is put, buttons are tapped. */
class Thumbs {
  constructor() {
    this.held = new Set();
  }

  async stick(page, wanted) {
    for (const way of this.held) {
      if (!wanted.includes(way)) await page.keyboard.up(KEYS[way]);
    }
    for (const way of wanted) {
      if (!this.held.has(way)) await page.keyboard.down(KEYS[way]);
    }
    this.held = new Set(wanted);
  }

  async tap(page, button) {
    await page.keyboard.down(KEYS[button]);
    await page.waitForTimeout(40);
    await page.keyboard.up(KEYS[button]);
  }
}

/** Which ways to hold for a direction on the ground, right and up the screen. */
function ways(du, dw) {
  const size = Math.hypot(du, dw) || 1;
  const held = [];
  if (dw / size > 0.38) held.push('up');
  if (dw / size < -0.38) held.push('down');
  if (du / size > 0.38) held.push('right');
  if (du / size < -0.38) held.push('left');
  return held;
}

class FootballPlayer {
  constructor() {
    this.thumbs = new Thumbs();
    this.calls = 0;
    this.since = 0;
    this.mode = '';
    this.plays = 0;
  }

  async look(page) {
    const state = await page.evaluate(() => {
      const { mode, isPassPlay, windowsOpen, possession, carrierId, controlledDefenderId } =
        window.__mlf;
      const players = window.__stage.players.map((p) => ({ ...p }));
      const filmed = window.__film?.done === true;
      const steered = carrierId && players.find((p) => p.id === carrierId);
      const mine = controlledDefenderId && players.find((p) => p.id === controlledDefenderId);
      const falling = players.some((p) => p.move === 'fall');
      return {
        ...{ mode, isPassPlay, windowsOpen, possession },
        ...{ players, filmed, steered, mine, falling },
      };
    });
    if (state.mode !== this.mode) {
      this.mode = state.mode;
      this.since = Date.now();
      if (state.mode === 'LIVE') this.plays++;
    }
    state.for = Date.now() - this.since;
    state.plays = this.plays;
    return state;
  }

  async act(page, state) {
    const { thumbs } = this;
    const ours = state.possession === 'home';
    if (state.mode === 'PICK' && ours && state.for > 900) {
      // Run, pass, run, pass: both are worth seeing.
      await thumbs.tap(page, ['A', 'C', 'B', 'C'][this.calls++ % 4]);
    } else if (state.mode === 'PRE_SNAP' && ours && state.for > 1100) {
      await thumbs.tap(page, 'C');
    } else if (state.mode === 'LIVE' && ours && state.isPassPlay) {
      if (state.for < 500) await thumbs.stick(page, ['down']);
      else if (!state.windowsOpen) {
        await thumbs.stick(page, []);
        await thumbs.tap(page, 'C');
      } else if (state.for > 1500) await thumbs.tap(page, this.mostOpen(state));
    } else if (state.mode === 'LIVE' && ours && state.steered) {
      await thumbs.stick(page, this.runLane(state));
    } else if (state.mode === 'LIVE' && state.mine && state.steered) {
      const { mine, steered } = state;
      await thumbs.stick(page, ways(steered.u - mine.u, steered.w + 1 - mine.w));
    } else await thumbs.stick(page, []);
  }

  /** Upfield, away from whoever stands in the way. */
  runLane({ steered, players }) {
    let side = 0;
    for (const p of players) {
      if (p.id.startsWith('home')) continue;
      const [du, dw] = [p.u - steered.u, p.w - steered.w];
      if (dw < -1 || dw > 9 || Math.abs(du) > 6) continue;
      side -= Math.sign(du || 1) / (Math.abs(du) + 1);
    }
    if (Math.abs(steered.u) > 22) side = -Math.sign(steered.u);
    return ways(Math.max(-0.9, Math.min(0.9, side)), 1);
  }

  /** The receiver with the most room around him. */
  mostOpen({ players }) {
    const slots = { A: 'WR/TE', B: 'RB2/WR', C: 'RB1' };
    let best = 'A';
    let room = -1;
    for (const [button, slot] of Object.entries(slots)) {
      const receiver = players.find((p) => p.id === `home-${slot}`);
      if (!receiver) continue;
      const nearest = Math.min(
        ...players
          .filter((p) => p.id.startsWith('away'))
          .map((p) => Math.hypot(p.u - receiver.u, p.w - receiver.w)),
      );
      if (nearest > room) [best, room] = [button, nearest];
    }
    return best;
  }
}

class HockeyPlayer {
  constructor() {
    this.thumbs = new Thumbs();
    this.phase = '';
    this.since = 0;
    this.pressed = 0;
  }

  async look(page) {
    const state = await page.evaluate(() => {
      const { match, puck, steered, players } = window.__stage;
      const filmed = window.__film?.done === true;
      const mine = players.find((p) => p.id === steered[0]);
      return { ...match, puck, mine, players: players.map((p) => ({ ...p })), filmed };
    });
    if (state.phase !== this.phase) {
      this.phase = state.phase;
      this.since = Date.now();
    }
    state.for = Date.now() - this.since;
    // Right after a face-off the camera may still be on its way: no moment for a picture.
    state.calm = state.phase === 'PLAY' && state.for > 700;
    state.ours = state.mine !== undefined && state.carrier === state.mine.id;
    state.falling = state.players.some((p) => p.move === 'fall');
    return state;
  }

  async act(page, state) {
    const { thumbs } = this;
    const { mine, puck, players } = state;
    if (state.phase === 'MATCH_END' && state.for > 2000) await thumbs.tap(page, 'A');
    if (state.phase !== 'PLAY' || !mine) {
      await thumbs.stick(page, []);
      return;
    }
    const now = Date.now();
    const rested = now - this.pressed > 450;
    if (state.ours) {
      // Skate at the net from the side, pass on the way, shoot from close by.
      const goal = { u: mine.u > 0 ? 9 : -9, w: 168 };
      await thumbs.stick(page, ways(goal.u - mine.u, goal.w - mine.w));
      const crowded = players.some(
        (p) => p.id.startsWith('away') && Math.hypot(p.u - mine.u, p.w - mine.w) < 9,
      );
      if (mine.w > 138 && rested) {
        this.pressed = now;
        await thumbs.tap(page, 'A');
      } else if (crowded && mine.w > 70 && rested) {
        this.pressed = now;
        await thumbs.tap(page, 'B');
      }
      return;
    }
    await thumbs.stick(page, ways(puck.u - mine.u, puck.w - mine.w));
    const near = Math.hypot(puck.u - mine.u, puck.w - mine.w);
    if (rested && near < 6.5) {
      this.pressed = now;
      await thumbs.tap(page, 'C');
    } else if (rested && near > 45) {
      this.pressed = now;
      await thumbs.tap(page, 'B');
    }
  }
}

/** Run in the page: in the next huddle, let the time of a football quarter run out. */
const runOut = (quarter) => `new Promise((done) => {
  const look = () => {
    const { mode, session } = window.__mlf;
    if (mode !== 'PICK') return requestAnimationFrame(look);
    Object.assign(session, { quarter: ${quarter}, clock: 0.1, clockRunning: true });
    done(true);
  };
  look();
})`;

/** Run in the page: play hockey on until the match is in a phase, and a little longer. Tells
 *  whether it got there. */
const playTo = (phase, more = 150) => `(() => {
  const { __stage: stage } = window;
  for (let i = 0; i < 90000 && stage.match.phase !== '${phase}'; i++) stage.advance(1);
  const there = stage.match.phase === '${phase}';
  stage.advance(${more});
  return there;
})()`;

export const DRIVERS = {
  football: {
    url: '/football/?look=new',
    create: () => new FootballPlayer(),
    /** Moments worth a picture, in the order they come up. */
    moments: {
      huddle: (s) => s.mode === 'PICK' && s.for > 700,
      run: (s) => s.mode === 'LIVE' && !s.isPassPlay && s.for > 1100,
      tackle: (s) => s.mode === 'BANNER' && s.for > 350 && s.falling,
      pass: (s) => s.mode === 'LIVE' && s.windowsOpen && s.for > 1200,
    },
    stops: { break: runOut(1), halftime: runOut(2), result: runOut(4) },
    clipFrom: (s) => s.mode === 'PRE_SNAP' && s.for > 500,
  },
  hockey: {
    url: '/hockey/?look=new',
    /** A match in which somebody is sent off early, with the puck in the lower corner. */
    stopsUrl: '/hockey/?look=new&cpu=nasty&seed=2',
    create: () => new HockeyPlayer(),
    moments: {
      faceoff: (s) => s.phase === 'FACEOFF' && s.for > 1500,
      rush: (s) => s.calm && s.ours && s.puck.w > 110,
      check: (s) => s.calm && s.falling,
      net: (s) => s.calm && s.puck.w > 156,
    },
    stops: {
      penalty: playTo('PENALTY', 30),
      break: playTo('PERIOD_END'),
      result: playTo('MATCH_END', 60),
    },
    clipFrom: (s) => s.calm && s.for > 300,
  },
};

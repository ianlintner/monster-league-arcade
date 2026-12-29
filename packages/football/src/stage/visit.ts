/**
 * One visit to the football game in the new look: title, teams, match-up, match, final score, and
 * again. All of it is one picture; the page is never loaded again and nothing on it moves.
 */
import * as Phaser from 'phaser';
import { InputManager, getArena, safeStorage, type FactionId } from '@monster-league/shared-core';
import { GameScreen, type StagePlace } from '@monster-league/shared-core/stage';
import {
  Art,
  HUD_ART,
  MENU_ART,
  MatchUpScreen,
  TITLE_ART,
  TeamSelectScreen,
  TitleScreen,
  type Screen,
} from '@monster-league/shared-core/ui16';
import type { AudioSink } from '../scenes/matchAudio';
import { prepareMatch, type MatchOptions } from '../scenes/matchBoot';
import { isFactionId, type MatchSetup } from '../scenes/matchSetup';
import { OFFERED } from './casting';
import { loadFootballArt, loadTeams, type FootballArt } from './loadArt';
import { StageScene, type Ways } from './stageScene';

export interface VisitOptions extends MatchOptions {
  readonly setup: MatchSetup;
  /** Begin at the title. Otherwise the match of `setup` starts at once, as a link to it promises. */
  readonly title: boolean;
  readonly sound?: Ways['sound'];
  /** A picture that is needed later did not arrive: this visit cannot go on with `match`. */
  readonly fail?: (error: unknown, match: MatchSetup) => void;
}

/** Every picture of the interface together is smaller than one of the characters. */
const ALL_ART: readonly string[] = [...new Set([...TITLE_ART, ...MENU_ART, ...HUD_ART])];

/** Nobody waits longer than this for the pictures of his next match. */
const PATIENCE_SECONDS = 30;

function inTime<T>(pictures: Promise<T>): Promise<T> {
  const tooLate = new Promise<never>((_, giveUp) => {
    const error = new Error(`nothing after ${PATIENCE_SECONDS} seconds`);
    setTimeout(() => giveUp(error), PATIENCE_SECONDS * 1000);
  });
  return Promise.race([pictures, tooLate]);
}

/** The field is a graveyard in every match until the other places are built. */
const PLACE = 'cursed-graveyard';

export interface VisitArt {
  readonly interface: Art;
  readonly match: FootballArt;
}

type Teams = Pick<MatchSetup, 'home' | 'away'>;
/** The ordinary look remembers its own match, with a place and a number of players. */
const LAST_TEAMS = 'mla.football.newLook.teams';

/** The teams of the last visit, as long as both are still on offer. */
function lastTeams(): Teams | null {
  const [home, away] = (safeStorage.getItem(LAST_TEAMS) ?? '').split(' ');
  const known = [home, away].every((id) => isFactionId(id) && OFFERED.includes(id));
  return known && home !== away ? ({ home, away } as Teams) : null;
}

/** The first match: the one of a link, or the teams of the last visit. */
export function firstSetup({ setup, title }: VisitOptions): MatchSetup {
  if (!title) return setup;
  const teams = lastTeams() ?? { home: OFFERED[0]!, away: OFFERED[1]! };
  return { ...setup, ...teams, arena: PLACE, players: 1 };
}

/**
 * Fetch everything before the first picture. A visit that has begun never waits, and one that cannot
 * be shown as a whole never begins.
 */
export async function loadVisit(options: VisitOptions): Promise<VisitArt> {
  const [art, match] = await Promise.all([
    new Art().need(ALL_ART),
    loadFootballArt(firstSetup(options)),
  ]);
  return { interface: art, match };
}

/** One tune for menus and one for the match. The engine changes it with every snap, from the start. */
function steady(sink: AudioSink): AudioSink {
  return {
    playBgm: () => {},
    playSfx: (id) => sink.playSfx(id),
    playVoice: (id) => sink.playVoice(id),
    isUnlocked: () => sink.isUnlocked?.() ?? false,
    getSettings: () => sink.getSettings?.() ?? { muted: false },
  };
}

export class Visit {
  private readonly options: VisitOptions;
  private readonly art: VisitArt;
  private readonly game: GameScreen;
  private readonly input: InputManager;
  private setup: MatchSetup;
  private match: Phaser.Game | null = null;
  private ended = false;

  constructor(place: StagePlace, options: VisitOptions, art: VisitArt) {
    this.options = options;
    this.art = art;
    this.setup = firstSetup(options);
    this.input = options.input ?? new InputManager();
    this.input.attach(window);
    this.game = new GameScreen({
      place,
      input: this.input,
      art: art.interface,
      onAnswer: (by) => options.audio?.playSfx(by === 'button' ? 'bleep-c' : 'bleep-b'),
    });
    if (options.title) this.title();
    else this.kickOff(this.setup);
  }

  end(): void {
    this.ended = true;
    this.stop();
    this.input.detach();
    this.game.dispose();
  }

  private title(): void {
    this.open(new TitleScreen(() => this.teams()));
  }

  private teams(): void {
    const { home, away } = this.setup;
    const onDone = (mine: FactionId, theirs: FactionId): void => this.matchUp(mine, theirs);
    this.open(
      new TeamSelectScreen({ home, away, teams: OFFERED, onDone, onBack: () => this.title() }),
    );
  }

  private matchUp(home: FactionId, away: FactionId): void {
    const setup = (this.setup = { ...this.setup, home, away });
    safeStorage.setItem(LAST_TEAMS, `${home} ${away}`);
    // the kits change sides with the teams; the ball and the fences are here already
    const { props } = this.art.match;
    const ready = inTime(loadTeams(setup)).then((teams) => ({ props, teams }));
    let gone = false;
    ready.catch((error: unknown) => {
      if (!gone && !this.ended) this.options.fail?.(error, setup);
    });
    const onDone = (): void => {
      void ready.then(
        (match) => gone || this.ended || this.kickOff(setup, match),
        () => {},
      );
    };
    const onBack = (): void => {
      gone = true;
      this.teams();
    };
    this.open(new MatchUpScreen({ home, away, onDone, onBack }));
  }

  /** Show a menu on the picture; a match that is still there is over. */
  private open(screen: Screen): void {
    this.options.audio?.playBgm('monster-bowl-fanfare');
    this.game.open(screen);
    this.stop();
  }

  private kickOff(setup: MatchSetup, art = this.art.match): void {
    if (this.match) return;
    const { audio, bowl } = this.options;
    audio?.playBgm('graveyard-network');
    prepareMatch({
      ...this.options,
      setup,
      input: this.input,
      ...(audio ? { audio: steady(audio) } : {}),
    });
    StageScene.canvas = this.game;
    StageScene.art = art;
    StageScene.stadium = getArena(setup.arena).name.toUpperCase();
    StageScene.ways = this.ways(Boolean(bowl));
    // Phaser runs the match but draws nothing: its own canvas is one pixel and never joins the page.
    this.match = new Phaser.Game({
      type: Phaser.CANVAS,
      parent: null,
      width: 1,
      height: 1,
      audio: { noAudio: true },
      banner: false,
      scale: { mode: Phaser.Scale.NONE },
      scene: StageScene,
    });
  }

  private ways(bowl: boolean): Ways {
    const { sound, title } = this.options;
    // a cup match is played to its end, and leads back to the bracket
    if (bowl) return { sound };
    const leave = title ? { leave: () => this.title() } : {};
    return { sound, newTeams: () => this.teams(), ...leave };
  }

  private stop(): void {
    const { match } = this;
    if (!match) return;
    this.match = null;
    // Phaser takes the scene apart a frame later, and the scene lets go of the keys then
    match.events.once(Phaser.Core.Events.DESTROY, () => {
      if (!this.match && !this.ended) this.input.attach(window);
    });
    match.destroy(true);
  }
}

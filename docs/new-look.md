# The new look

Both games can be played in a 16-bit look: open them with `?look=new`. The ordinary look stays the
default and nothing links to the new one yet.

- `/football/?look=new` starts at the title: teams, match-up, match, final score, and again.
- A link that names its match (`&home=reapers&away=deadskins`) and a match of the Monster Bowl begin with
  the kick-off. In hockey the ordinary page sets the match up, and the new look begins with the face-off.
- When its code or one of its pictures cannot be loaded, the ordinary look starts instead and says so.

## One picture

The whole visit is one picture, shown at a whole number of screen pixels for each pixel of its own. Menus, field, players, score, cards and touch buttons are all drawn into it. The page around
it never changes, so nothing on it can move.

- `packages/shared-core/src/stage/gameScreen.ts` owns that picture. `open(screen)` shows a menu,
  `hand(screen, ...)` gives the picture to a match, and `paint(draw, above)` draws one frame of it. What
  lies over a running play is drawn before the ball, so no word can hide the ball. Cards, banners and
  menus lie over everything.
- `packages/football/src/stage/visit.ts` goes from screen to screen, `stageScene.ts` runs the match,
  `footballStage.ts` shows it, and `matchInterface.ts` tells and asks. The rules are the ones of the
  ordinary look; none of these files decides anything.
- `packages/hockey/src/stage/` has the same parts for hockey.

## Who plays where

`packages/football/src/stage/casting.ts` is the only place that names characters. For every team it
lists who plays which part, the best one first. A part goes to the first name whose sheets are in the
game (`FINISHED`), so a team is complete with one character and gets better with each one that comes.
To bring one in, add its sheets to `public/assets/characters` and its name to that list.

A team without any finished character keeps its old sprites. It is not offered in the new look, and in a
match that a link asks for both teams wear the old ones, so the two never stand on one field.

## The rhythm

`packages/football/src/stage/rhythm.ts` holds the times. A small play is over a second after the whistle.
A big one gets a banner, a held picture, a shake and the crowd. The next play call is never more than two
seconds away, and any button skips the wait. Only a kick may take longer: the ball has to come down.

A kick and the try after a touchdown are decided by the rules in one moment. `kick.ts` and
`extraPoint.ts` show how it came to that.

## Look at it

`window.__stage` tells where everything is, and `window.__screen` what can be seen and pressed.
The browser tests (`e2e/stage-*.spec.ts`) press only what the picture shows, with keys and with touches.

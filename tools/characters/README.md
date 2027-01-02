# Monster maker

Makes the players for the 16-bit look: 8 directions, 4 to 10 frames a move, four drawn sizes, 15
colours each. One settings file per monster, no drawing by hand.

![The six characters from eight sides, and in black](docs/cast.png)

![All six running](docs/run.gif)

## The cast

| File                | Name            | Team                 | Number | Build  | What gives him away in plain black        |
| ------------------- | --------------- | -------------------- | ------ | ------ | ----------------------------------------- |
| `skeleton-qb`       | Rib Rodriguez   | Boneyard Reapers     | 13     | normal | bare skull, thin waist, an arm held high  |
| `skeleton-runner`   | Skip Femur      | Boneyard Reapers     | 31     | light  | a long torn scarf, a sprinter's crouch    |
| `skeleton-defender` | Coffin Kowalski | Boneyard Reapers     | 90     | heavy  | spikes on the helmet, horns on the pads   |
| `zombie-lineman`    | Lurch McSlab    | Fester Valley Stiffs | 66     | heavy  | the widest of all, no neck, one torn pad  |
| `zombie-runner`     | Rotgut Riley    | Fester Valley Stiffs | 28     | light  | a tall mohawk, deep wide crouch, arms low |
| `zombie-defender`   | Hatchet Hoskins | Fester Valley Stiffs | 54     | normal | a hatchet stuck in his helmet, long arms  |

The scarf and the mohawk belong to the two runners alone. They are the stars.

## The moves

| Move                           | Who             | What happens, and the events the file names                                  |
| ------------------------------ | --------------- | ---------------------------------------------------------------------------- |
| `stance`, `run`, `celebrate`   | all             | loops                                                                        |
| `throw`                        | passer, runners | `release`                                                                    |
| `give`, `take`                 | passer, runners | the two sides of a hand-off: `give`, `take`                                  |
| `carry`                        | all but heavy   | the run with the ball tucked away, frame for frame the same legs             |
| `catch`, `catchover`           | who catches     | standing with a jump, and over the shoulder at full speed: `catch`           |
| `stiffarm`, `breaktackle`      | ball carriers   | a hand in the other man's face (`contact`); hit, whirl, gone (`hit`, `free`) |
| `line`, `explode`              | the heavy ones  | three-point stance, a hand on the grass, and out of it into the block (`go`) |
| `engage`, `push`, `pushed`     | who blocks      | into the other man (`contact`), winning, losing                              |
| `pancake`                      | the heavy ones  | he lifts him (`lift`), drives him into the ground (`land`), gets up          |
| `dive`, `fall`, `trip`, `slam` | all             | forward, on the back, caught by the foot, wrapped up and put down (`down`)   |
| `getup`, `pushup`              | all             | up again: `getup` after `fall` and `slam`, `pushup` after `dive` and `trip`  |

A move that starts or ends in the run keeps its legs, so the game can change between them in the middle
of a stride.

## The decision: build them, do not paint them over

Both ways were tried on the same eight frames of the skeleton's run, from behind, from the side and
from the front.

|                                                    | 1. Built in 3D, finished as pixels | 2. Same frames painted over by an image model |
| -------------------------------------------------- | ---------------------------------- | --------------------------------------------- |
| Helmet pixels that change from frame to frame      | 5.7 %                              | 46 %                                          |
| Shoulder pad pixels that change                    | 41 % (they swing)                  | 48 %                                          |
| Body area that jumps from frame to frame           | 7.4 %                              | 16 %                                          |
| Single frames, blind score out of 10               | 7.7                                | 8.4                                           |
| Five run frames in a row, from behind, front, side | 9, 9, 7                            | 6, 5.5, 9                                     |
| Time for one character, 1,984 frames               | 3 to 4 minutes                     | about 4 hours, two paintings at a time        |

One frame at a time the painter draws a little better: clearer ribs, clearer bones. In a row the built
frames win from behind and from the front, the two sides that football shows most. The painted helmet is
a slightly different helmet in every frame, and seen from the front the painted body is 39 pixels high
in one frame and 51 two frames later. Only from the side do the painted legs read better. And a change
to a monster is a new number in a file instead of a new round of paintings.

The blind score is an image model judging the versions under the captions A and B, in both orders: three
sets of single frames, and a strip from each side. It is a second opinion, not proof. The other numbers
come from `monsterkit/flicker.py`. The four hours are worked out from six real paintings of just under a
minute each, made over a slightly earlier state of the built frames.

Painting is still useful once per monster: a painted model sheet shows what the settings should aim
for. The tones here were read off such sheets and off the target picture.

![Built on the left, painted over on the right](docs/routes.png)

## Why it does not look like plastic 3D

Blender only answers questions about each sprite pixel: which part is here, which way does it face,
how much light reaches it. The drawing happens afterwards, by the rules a pixel artist uses:

- Each pixel belongs to one material and one tone. Nothing is blended or scaled down.
- The parts vote inside each pixel. Thin lines (seams, cracks, folds) get a louder voice, so they stay
  one pixel wide at every size.
- Head, chest, pads, hands and boots move in whole pixels. While running, the helmet only bobs, so
  it is the same drawing in all eight frames.
- Eyes, teeth, stitches, ribs, rivets and numbers are set on the finished pixel grid.
- An outline all the way round in night purple, the darkest of the 15 colours. It also fills the
  deepest folds and every bony joint: about a third of a figure, as on the skeletons in the target
  picture. Far limbs are a tone darker.
- The pose is cheated a little for each side it is seen from, so that no leg or arm hides behind the
  body.

## Make another monster

1. Copy a file in `settings/` and change it. `ghoul-runner.json` was made this way, without touching
   any code.
2. Take a first look (about 15 seconds):

   ```sh
   export BLENDER_HOST=<machine with Blender> BLENDER_BIN=<path to blender>
   python make.py sample ghoul-runner --moves stance,run
   python make.py look ghoul-runner --moves run --dirs N,E,S --out look.png
   python make.py film ghoul-runner,skeleton-qb   # turntables, moves as GIFs, black shapes
   ```

3. When it looks right, make every move, direction and size, and pack them (about 10 minutes for a
   character with sixteen moves):

   ```sh
   python make.py sample ghoul-runner --sizes all
   python make.py pack ghoul-runner
   ```

Without `BLENDER_HOST`, Blender runs on this machine. It was made with Blender 5.3. Python needs the
packages in `requirements.txt`.

An ID has letters, digits and hyphens. `--moves`, `--dirs` and `--sizes` take names with commas
between, or `all`. Moves and directions start with `all`, sizes with `1`, in every command.

### When does a change need Blender again?

Blender leaves samples in `build/`. `sample` replaces them once a render is complete; when Blender
fails, the command fails and the old ones stay. Each file remembers what it was taken with: body,
look, acting, camera, and the code that shapes them. When one of those has changed since, `look`,
`film`, `repaint` and `pack` name the files and stop, and no sheet is touched.

Colours, materials, marks, the number and the names are added after sampling. Change them and run
`pack` again, that takes less than a minute.

What a settings file holds:

| Block       | What it decides                                                                             |
| ----------- | ------------------------------------------------------------------------------------------- |
| `body`      | Bone lengths and joints, in pixels at full size                                             |
| `look`      | Shapes: head and helmet, trunk, pads, arms, hands, hips, legs, boots                        |
| `moves`     | Acting: stance, stride, lean, arm swing, tempo; `carry.show` shifts the ball arm everywhere |
| `palette`   | 15 colours: name, home, and away where it differs                                           |
| `materials` | Which colours a material uses, dark to light, and where one tone turns to another           |
| `marks`     | Eyes, teeth, stitches, ribs, rivets, numbers                                                |
| `fit`       | Draws the man smaller or larger; block and stride follow, the ball does not                 |

## What the game gets

`public/assets/characters/<id>.json` and one sheet per drawn size (`-100`, `-88`, `-76`, `-64`).

- A sheet is a 16-colour PNG. Colour number 0 is clear. The file shows the home kit; to draw the
  away kit, replace the home colours by the away colours with the same number.
- `facings` go clockwise from running up the screen: N, NE, E, SE, S, SW, W, NW. All eight are drawn,
  so numbers and the torn sleeve are never mirrored.
- `sizes[size].frames[move]` is one row of numbers, nine per frame, named in `frame`. Frame `f` of
  facing `d` starts at `(d * frameCount + f) * 9`.
- `footX` and `footY` are the point between the feet, counted from the top left corner of the box. Put
  it on the player's place on the field. In a jump or a fall it can lie outside the box, mostly below
  it: use it as it is and do not clamp it.
- `ballX` and `ballY`, counted from the foot point, are the middle of a ball in the right hand, as the
  hand is drawn. Like the foot point it is a corner where four pixels meet: a ball 10 pixels wide starts
  5 pixels to the left of it. Draw the ball after the player when `ballInFront` is 1, before the player
  when it is 0. It is one answer for the whole ball: in front when nothing but the holding hand covers
  the four pixels at its middle, and when that gets more of its pixels right than hiding it. When it is 2,
  the drawing shows the ball already, under an arm or between two hands: draw no other one. The point still
  says where it is.
- `block` says where two bodies lock. Each man has a meeting point on the grass, `meet[facing]`, counted from
  his foot point to the right and down, in pixels at full size. Lay the two points on each other, let the men
  face each other, and pads and hands meet with no gap and no head in front of the other face. `reach` is how
  far ahead of his feet that point is, and `aside` how far the other man stands to his left, in the same
  pixels, measured on the ground. So the two feet points are `reach + reach` apart.
- `moves.run.ground` is how far one run cycle carries, in pixels at full size. Divide it by the pixels
  per yard where players have their full size: that is the ground to cover per cycle, or feet slide.
- `ms` is the time of each frame, `events` names frames such as `step`, `release`, `contact`, `land`.
- Who goes down or gets up at an angle is shown from his side: those frames point at the pictures of E and W.

## Tests

```sh
python -m unittest discover -s tests
```

They check that limbs keep their length, that hands and boots stay above the ground, that thin lines
never break, that numbers are never mirrored, that no two of the six can be confused in black, that
the lineman shows a third more of himself than the quarterback, that those two stay within the sizes
asked for (52 and 58 pixels, standing and running), that a move which runs into another ends in the
picture the other starts with, that a block closes at the distance the files give, whoever fights
whom, that the ball lies in the hand and can be seen, and that every packed frame comes back pixel for
pixel. Ball depth occlusion always runs against the committed Blender sample fixture in `tests/fixtures/`,
and also checks every frame in `build/` whenever full local samples are present.

`node tools/stage/lineup.mjs line.png` draws a whole line of scrimmage with these files and the stage of
the game, without a browser. That is the quickest way to see whether new sheets fit.

## Not done yet

- Numbers are part of the drawing. Another number means `make.py pack` again, not another render.
- No sliding and no skating yet, and no puck or stick in the hands.
- The ghoul proves that the tools carry over. It is not a finished character, and its sheets are not
  packed.

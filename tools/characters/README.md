# Monster maker

Makes the players for the 16-bit look: 8 directions, 8 to 10 frames a move, four drawn sizes, 15
colours each. One settings file per monster, no drawing by hand.

![Run cycle of both characters](docs/cast.png)

## The decision: build them, do not paint them over

Both ways were tried on the same eight frames of the skeleton's run, from behind, from the side and
from the front.

|                                                 | 1. Built in 3D, finished as pixels | 2. Same frames painted over by an image model |
| ----------------------------------------------- | ---------------------------------- | --------------------------------------------- |
| Helmet pixels that change from frame to frame   | 5.5 %                              | 43 %                                          |
| Shoulder pad pixels that change                 | 40 % (they swing)                  | 44 %                                          |
| Frames that lost the pose, the size or a number | none of 24                         | at least 4 of 24                              |
| Look of a single frame, blind score out of 10   | 8.5                                | 7.8                                           |
| Time for one character, 1,984 frames            | about 3 and a half minutes         | about 4 hours, two paintings at a time        |

The blind score is an image model ranking the versions with the captions A, B and C, each version
once in each place. It is a second opinion, not proof. The flicker numbers come from
`monsterkit/flicker.py`.

Painting is still useful once per monster: a painted model sheet shows what the settings should aim
for. The tones here were read off such sheets and off the target picture.

![Built on the left, painted over on the right](docs/routes.png)

## Why it does not look like plastic 3D

Blender only answers questions about each sprite pixel: which part is here, which way does it face,
how much light reaches it. The drawing happens afterwards, by the rules a pixel artist uses:

- Each pixel belongs to one material and one tone. Nothing is blended or scaled down.
- The parts vote inside each pixel. Thin lines (seams, cracks, folds) get a louder voice, so they stay
  one pixel wide at every size.
- Head, chest, pads, hands and boots move in whole pixels. While running, the helmet is the same
  drawing in all eight frames.
- Eyes, teeth, stitches, ribs, rivets and numbers are set on the finished pixel grid.
- Dark coloured outlines, softer where the light falls. Far limbs are a tone darker.
- From the side, the pose is cheated a little so that no leg or arm hides behind the body.

## Make another monster

1. Copy a file in `settings/` and change it. `ghoul-runner.json` was made this way, without touching
   any code.
2. Take a first look (about 15 seconds):

       export BLENDER_HOST=<machine with Blender> BLENDER_BIN=<path to blender>
       python make.py sample ghoul-runner --moves stance,run
       python make.py look ghoul-runner --moves run --dirs N,E,S --out look.png

3. When it looks right, make every move, direction and size, and pack them (3 to 4 minutes):

       python make.py sample ghoul-runner --moves all --sizes 1,0.88,0.76,0.64
       python make.py pack ghoul-runner

Without `BLENDER_HOST`, Blender runs on this machine. Python needs numpy and Pillow.

What a settings file holds:

| Block       | What it decides                                                                  |
| ----------- | -------------------------------------------------------------------------------- |
| `body`      | Bone lengths and joints, in pixels at full size                                  |
| `look`      | Shapes: head and helmet, trunk, pads, arms, hands, hips, legs, boots             |
| `moves`     | Acting: stance, stride, lean, arm swing, tempo of each move                      |
| `palette`   | 15 named colours for home, and the kit colours that change for away              |
| `materials` | Which colours a material uses, dark to light, and where one tone turns to another |
| `marks`     | Eyes, teeth, stitches, ribs, rivets, numbers                                     |

## What the game gets

`public/assets/characters/<id>.json` and one sheet per drawn size (`-100`, `-88`, `-76`, `-64`).

- A sheet is a 16-colour PNG. Colour number 0 is clear. The file shows the home kit; to draw the
  away kit, replace the home colours by the away colours with the same number.
- `facings` go clockwise from running up the screen: N, NE, E, SE, S, SW, W, NW. All eight are drawn,
  so numbers and the torn sleeve are never mirrored.
- `sizes[size].frames[move]` is one row of numbers, nine per frame, named in `frame`. Frame `f` of
  facing `d` starts at `(d * frameCount + f) * 9`.
- `footX` and `footY` are the point between the feet, inside the trimmed box. Put it on the player's
  place on the field.
- `ballX`, `ballY` (from the foot point) is where a ball sits in the right hand. Draw the ball after
  the player when `ballInFront` is 1, before the player when it is 0.
- `ms` is the time of each frame, `events` names frames such as `step`, `release`, `contact`, `land`.

## Tests

    python -m unittest discover -s tests

They check that limbs keep their length, hands and boots stay above the ground, thin lines never
break, numbers are never mirrored, and that every packed frame comes back pixel for pixel.

## Not done yet

- Numbers are part of the drawing. Another number means `make.py pack` again, not another render.
- No sliding, blocking or skating moves yet, and no puck or stick in the hands.
- The ghoul is a proof that the tools carry over, not a finished character. Its sheets are not packed.

# ML-FIT — issues 22–25 checked against `main`

Checked on 2026-12-25. `github/main` is `689de77` (the same commit this card's branch starts from), so every fix named below is already in `main`. The issues were **not** closed: that decision belongs to the issue owner. Tasks: issues 22, 23, 24 and 25 are all fixed and can be closed.

| Issue                                     | PR that fixed it                                                                      | Proof on current `main`                                                                                                                                                                                                                                   | Verdict          |
| ----------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| #22 Monster Bowl has no caller            | #40 (merge `0efe80d`)                                                                 | `apps/arcade-hub/src/football.ts` routes `?mode=bowl` into `mountSetupScreen`, `startBowlRun`/`showBracket`; `e2e/monster-bowl.spec.ts` drives bracket → semifinal → resume → champion via real input.                                                    | Fixed, can close |
| #23 Nasty Audible / Bribe Ref unreachable | #27/`#28` on `main`, with #38 (merge `0d55740`) adding real-input regression coverage | `packages/football/src/scenes/preSnapRouter.ts:147,169` makes the actual `session.callNasty()` calls from real pre-snap input; `e2e/nasty-audible.spec.ts`, `e2e/bribe-ref.spec.ts` and `e2e/two-player.spec.ts` assert the state changes from keys/taps. | Fixed, can close |
| #24 PAT is automatic, no 2-point choice   | #47 (merge `689de77`)                                                                 | `packages/football/src/scenes/matchOutcome.ts` shows the KICK PAT / GO FOR 2 overlay; `e2e/pat-choice.spec.ts` taps both choices (keyboard and pointer) and asserts the +1/+2 deltas, plus a 5s auto-kick safety net.                                     | Fixed, can close |
| #25 Gamepad short press dropped           | #47 (merge `689de77`)                                                                 | `packages/shared-core/src/input/InputManager.ts` has `latchedPadButtons` + `sampleGamepads()`; `InputManager.test.ts:170` asserts a press sampled between polls is latched exactly once.                                                                  | Fixed, can close |

Commands used for the check:

- `git fetch github main` → `github/main = 689de77` (same as branch base).
- `gh issue view 22|23|24|25 --repo ianlintner/monster-league-arcade --json number,title,state,body` → all four are `OPEN`.
- `gh pr view 38|40|47 --repo ianlintner/monster-league-arcade --json state,mergedAt,mergeCommit` → all `MERGED`, merge commits `0d55740`, `0efe80d`, `689de77`.
- `grep -rn` over `apps/`, `packages/` and `e2e/` for the symbols listed above.
- `npm run check` on this branch: 444 tests passed, build OK.
- `E2E_PORT=4283 npx playwright test e2e/fit-setup.spec.ts`: 8 passed (six frame flows, the keyboard-cursor-in-scroller regression, and the hockey preview notice).

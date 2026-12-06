# Main Guide View phase 2b (2026-12-06), built on your 9:30 export
Overwrites 2 files only: `src/mainGuide/MainGuidePage.tsx`, `src/mainGuide/mainGuide.css`. No App.tsx, package or config changes.

- Next is back: a "Now playing" badge plus "Next 12:00 PM · <title>" strip under the picture, and a "Next ⏭" button that plays that program from its start. Read from the loaded schedule of the playing channel; if none is listed it says so and the button is disabled.
- Slim seek bar under the picture (click to seek), shown only when the stream reports a real duration.
- Overlays inside the miniplayer are trimmed (miniplayer only; the big player is untouched): the large transport bar and title strip are hidden (the box has its own controls), the waiting-room card is cut to one status line, Retry/error bars and resume/autoplay prompts are small, captions are small, and "Back to Guide" is hidden there because it opens the old TV Guide.
- The big "Live Caption" window in your last screenshot is Chrome's own Live Caption feature (chrome://settings/accessibility), not the app. The app cannot resize it; turn it off there if it gets in the way.
Test: tune a channel, check the Next strip, press Next, check that the waiting/error overlays are small.

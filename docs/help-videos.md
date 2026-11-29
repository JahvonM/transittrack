# How-to videos

Short captioned videos that show how to use the app, made from the app's own screens. Every person, bus and ride in them is made up (the browser tests' fleet: Rita Rider, Kevin Thomas, Bus 1, Grenada Transport Co.). No real data is filmed.

## Where they show

| Video | Shown |
| --- | --- |
| How to sign up | Sign-up page (Watch the sign-up video) |
| Set your pickup spot, Board the bus, Follow your bus, Get help | Passenger app → Help → How-to videos |
| Book a ride, Track your ride | Website → How to book |
| Start your shift, Pickups and directions | Driver tablet → More → Help & support |
| Add a passenger and card | Admin → Passengers |
| Send a guest their tracking link | Admin → Jobs |
| Update a tablet remotely | Admin → Kiosk tablets |

The button is `src/components/HowToVideo.jsx`, and the list of videos is `src/lib/howToVideos.js`. The files are `public/help-videos/<video>-<portrait|landscape>.mp4`, each with a `.jpg` poster. A phone held upright gets the portrait version when there is one. Nothing downloads until someone taps the button.

## Making them again

When a screen changes, film again and re-render that video.

1. **Film.** Push to a branch named `help-videos` (or `help-videos/...`). The **Help video screens** workflow runs `e2e/help/*.spec.js` with `playwright.help.config.js`. The app runs against the test fixtures, and map tiles are real. The workflow saves a screenshot per step, plus where the highlighted controls are, to the `help-shots` branch.
2. **Render.** The captions and render scripts for each video live outside the repo. Each step is the screenshot with its caption; after a moment the control to tap lights up in lime and the rest dims. A title card comes first and a "Need help?" card last.
3. **Voice.** There's no sound yet. To add a voiceover, record one line per step, and the render can time each step to its line.

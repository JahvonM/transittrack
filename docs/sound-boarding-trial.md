# Sound boarding (trial)

A passenger without a card holds their phone near the bus validator, taps **Board with sound**, and the phone plays a one-second high-pitched chirp carrying their boarding QR code. The validator hears it and shows their name, and they tap Boarding or Exiting, exactly like the Bluetooth backup.

It's a trial: off everywhere until switched on, per validator and per phone.

## How it works

- **Same code as the QR.** The chirp carries the passenger's permanent boarding QR code (`tt-code:` + 64 hex), the same one the QR and Bluetooth carry. The validator passes it to the boarding screen's Bluetooth handler, so the server checks it exactly the same way (`lookup_code`, verification pass, Boarding/Exiting). No server change. During the trial these boardings are recorded as **Bluetooth**.
- **On the air.** [ggwave](https://github.com/ggerganov/ggwave) (MIT), ultrasound "fastest" protocol, fixed length: the code's 32 bytes plus a 2-byte check (CRC-16/CCITT-FALSE). About 1.0 s of sound between 15 and 19.5 kHz.
- **Phone side** (`src/lib/soundBoarding.js`, `SoundBoardButton.jsx`): ggwave's web build, served from this site (`public/vendor/ggwave`), plays through Web Audio. Works in the phone app and in browsers, no app store update. It can't change the phone's volume (iPhone doesn't allow it at all), so the button tells the passenger to turn it up. On iPhone it plays even with the silent switch on (iOS 16.4+). A second tap while it plays doesn't start another chirp.
- **Validator side** (`android/app/src/main/cpp`, `SoundBoarding*.java`): ggwave's C++ built into the tablet app (from 2.3, build 14). Records 48 kHz 16-bit mono, only while the boarding screen is open and in front, from the microphone chosen in the settings: Automatic (UNPROCESSED where the device supports it, else VOICE_RECOGNITION), Unfiltered, Video (CAMCORDER), Speech (VOICE_RECOGNITION) or Standard (MIC). Decoded in memory; nothing is recorded or sent. The same code heard twice within 2 seconds counts once. Only ggwave's ultrasound-fastest protocol is decoded (from 2.4, build 15: also audible-fastest), and a payload that fails the check is dropped.

## Measured before the trial

On this code, with ggwave's web encoder and the validator's actual decoder:

| | |
|---|---|
| Chirp length | 1.02 s (a 44.1 kHz phone too) |
| Decoded | right as the chirp ends |
| At 8% of full volume, or with heavy hiss | decoded |
| 10 minutes of noise and random 15-19.5 kHz tones | 0 false codes |
| CPU | 10 minutes of audio decoded in 0.6 s on a laptop |

Not measured yet, and what the trial is for: real phone speakers and the validator's microphone (cheap ones lose a lot above 17-18 kHz), bus noise, and how far away it still works.

## Running the trial

1. Put tablet app 2.4 (build 15) on one boarding validator (remote update or cable). Build 14 works too, but hears only the high chirp and has no hearing bars.
2. On the validator: hidden settings corner → **Sound boarding (trial)** → switch on, allow the microphone. The status should say "Listening for phones".
3. On each test phone, open the app once with `?soundtrial=on` on the address, for example `https://app.mcsweenstransport.com/?soundtrial=on`, in the same browser or installed app the passenger uses (an iPhone home-screen app keeps its own settings, separate from Safari), then go to the boarding pass. **Trial: board with sound** appears under the Bluetooth backup. `?soundtrial=off` hides it again.
4. Volume up, phone's bottom edge near the validator's microphone, tap **Board with sound**.

Note for each try: phone model, distance, volume, bus engine on or off, whether the name came up, and how long it took. Try a few distances (5 cm, 15 cm, 50 cm, 2 m) so we know how far it reaches.

## When nothing is heard (first try, 2 December)

St.George NFC (Coolpad K18) has no UNPROCESSED microphone, so it listened on VOICE_RECOGNITION ("noise filter on this device") and never heard the chirp. On many cheap phones that source cuts everything above about 8 kHz. Run through ggwave's own decoder with that kind of filter (7 kHz), the high chirp is lost and the audible one still decodes; with no filter both do. 10 minutes of noise and random 300 Hz-20 kHz tones gave no false codes with both sounds switched on.

Build 15 adds, in the validator's Sound boarding (trial) settings:
- **Hearing bars:** "All sound" and "High-pitched sound (the chirp)", with a marker that holds the loudest moment for 3 seconds. Play the chirp next to the phone: if only "All sound" jumps, that microphone filters it out.
- **Microphone choice**, to try each source on that phone.
- On the passenger's phone, **Try the audible sound**: the same code as a lower (about 1.9-4.5 kHz), clearly audible beep. Validators on build 14 don't hear it.

Note which microphone and which sound worked, per validator model.

## Known limits

- **The code never changes.** Anyone recording nearby could copy a chirp and replay it, the same as photographing someone's QR, but without needing to be close. Codes that change every 30 seconds would fix this for QR, Bluetooth and sound, and that needs a server change.
- **Not silent.** Many children and young people hear 15-17 kHz as a faint whine, and the audible sound is a plain beep anyone hears.
- **Range isn't limited to the door.** Loud enough, it carries across the bus. The validator still shows the name and needs a tap to board, so a stray chirp can't board anyone by itself.
- **Microphone notice.** If this goes beyond a trial, the privacy policy needs a line about the validator's microphone, and Android shows a microphone indicator while it listens.

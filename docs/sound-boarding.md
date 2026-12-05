# Sound boarding

A passenger without a card, or whose QR won't scan, holds their phone near the bus's boarding phone and taps **Board with sound** on their boarding pass. The phone plays a one-second beep carrying their boarding QR code. The boarding phone hears it and shows their name, and they tap Boarding or Exiting, like the Bluetooth backup. It's recorded as **Sound**.

Started as a trial on 2 December 2026 and made a normal feature on 5 December with the audible beep: the boarding phones (Coolpad K18) filter out the ultrasonic chirp the trial started with (see below).

## How it works

- **Same code as the QR.** The beep carries the passenger's permanent boarding QR code (`tt-code:` + 64 hex), the same one the QR and Bluetooth carry, and the server checks it the same way (`lookup_code`, verification pass, Boarding/Exiting). `kioskCheckIn` accepts the method `sound` like `bluetooth`: a check-in without a valid lookup is refused.
- **On the air.** [ggwave](https://github.com/ggerganov/ggwave) (MIT), audible "fastest" protocol, fixed length: the code's 32 bytes plus a 2-byte check (CRC-16/CCITT-FALSE). About 1.0 s of sound between about 1.9 and 4.5 kHz.
- **Phone side** (`src/lib/soundBoarding.js`, `SoundBoardButton.jsx`): ggwave's web build, served from this site (`public/vendor/ggwave`), plays through Web Audio. Works in the phone app and in browsers, no app store update. It can't change the phone's volume (iPhone doesn't allow it at all), so the button tells the passenger to turn it up. On iPhone it plays even with the silent switch on (iOS 16.4+). A second tap while it plays doesn't start another beep.
- **Boarding phone side** (`android/app/src/main/cpp`, `SoundBoarding*.java`): ggwave's C++ built into the tablet app. Hears the audible beep from 2.4 (build 15); build 14 hears only the ultrasonic chirp, so update boarding phones to build 16. Records 48 kHz 16-bit mono, only while the boarding screen is open and in front, from the microphone chosen in the settings: Automatic (UNPROCESSED where the device supports it, else VOICE_RECOGNITION), Unfiltered, Video (CAMCORDER), Speech (VOICE_RECOGNITION) or Standard (MIC). Decoded in memory; nothing is recorded or sent. The same code heard twice within 2 seconds counts once, and a payload that fails the check is dropped.
- **Switched on by itself once.** The first time the boarding screen opens on a device it switches sound boarding on (Android asks for the microphone). After that the switch in Tablet & reader → **Sound boarding** decides, so a device someone turned off stays off. The same settings show hearing bars and the microphone choice for troubleshooting.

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

## Trying it on a boarding phone

1. Boarding phone on tablet app 2.4 or later (build 16).
2. Passenger's phone: open the boarding pass, turn the volume up, hold it close to the boarding phone, tap **Board with sound**.
3. If the name doesn't come up: Tablet & reader → Sound boarding. The "All sound" bar should jump while the beep plays. If it does and still no name, try another microphone.

## The trial (2 December)

St.George NFC (Coolpad K18) has no UNPROCESSED microphone, so it listened on VOICE_RECOGNITION ("noise filter on this device") and never heard the chirp. On many cheap phones that source cuts everything above about 8 kHz. Run through ggwave's own decoder with that kind of filter (7 kHz), the high chirp is lost and the audible one still decodes; with no filter both do. 10 minutes of noise and random 300 Hz-20 kHz tones gave no false codes with both sounds switched on.

Build 15 adds, in the validator's Sound boarding (trial) settings:
- **Hearing bars:** "All sound" and "High-pitched sound (the chirp)", with a marker that holds the loudest moment for 3 seconds. Play the chirp next to the phone: if only "All sound" jumps, that microphone filters it out.
- **Microphone choice**, to try each source on that phone.
- On the passenger's phone, **Try the audible sound**: the same code as a lower (about 1.9-4.5 kHz), clearly audible beep. Validators on build 14 don't hear it.

Result: the audible beep was heard on St.George NFC's speech microphone and brought up the passenger's name; the high chirp wasn't. Each heard code then took 3-5 s on the server, which the boarding screen took for no connection ("Connect to WiFi"): fixed by reading each company once per request (#124) and waiting 10 s for a code (#123).

## Known limits

- **The code never changes.** Anyone recording nearby could copy a chirp and replay it, the same as photographing someone's QR, but without needing to be close. Codes that change every 30 seconds would fix this for QR, Bluetooth and sound, and that needs a server change.
- **Not silent.** It's a plain beep anyone nearby hears.
- **Range isn't limited to the door.** Loud enough, it carries across the bus. The validator still shows the name and needs a tap to board, so a stray chirp can't board anyone by itself.
- **Microphone notice.** The privacy policy says the boarding phone listens only while its boarding screen is open and never records or sends the sound. Android shows a microphone indicator while it listens.

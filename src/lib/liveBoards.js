// Public airport boards the office can open to check flights by eye. Plain
// links: nothing is sent to these sites from the app, and nothing is copied
// from them.
export const LIVE_BOARDS = [
  { id: "fr24", name: "Flightradar24", detail: "Grenada (GND) arrivals and departures", url: "https://www.flightradar24.com/data/airports/gnd" },
  { id: "flightaware", name: "FlightAware", detail: "Grenada (TGPY) arrivals and departures", url: "https://www.flightaware.com/live/airport/TGPY" },
  { id: "flightstats-arr", name: "FlightStats · arrivals", detail: "Who is landing at Grenada", url: "https://www.flightstats.com/v2/flight-tracker/arrivals/GND" },
  { id: "flightstats-dep", name: "FlightStats · departures", detail: "Who is leaving Grenada", url: "https://www.flightstats.com/v2/flight-tracker/departures/GND" },
];

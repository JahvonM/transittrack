// Weather for the office TV: Open-Meteo (free, no key, no account). Only the
// office's public coordinates go out; nothing about people or jobs.
export const OFFICE_PLACE = { lat: 12.0561, lng: -61.7488, name: "St. George's" };
export const WEATHER_MS = 15 * 60_000;

export function weatherUrl({ lat, lng } = OFFICE_PLACE) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code,wind_speed_10m&hourly=precipitation_probability&forecast_hours=6&timezone=America%2FGrenada&wind_speed_unit=kmh`;
}

// WMO weather code -> words and an icon name.
export function conditionFor(code) {
  if (code <= 1) return { label: "Clear", icon: "sun" };
  if (code === 2) return { label: "Partly cloudy", icon: "cloud-sun" };
  if (code === 3) return { label: "Cloudy", icon: "cloud" };
  if (code === 45 || code === 48) return { label: "Fog", icon: "fog" };
  if (code >= 51 && code <= 57) return { label: "Drizzle", icon: "drizzle" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: "Rain", icon: "rain" };
  if (code >= 95) return { label: "Thunderstorm", icon: "storm" };
  return { label: "Weather", icon: "cloud" };
}

// Open-Meteo's answer -> what the strip shows, or null if it isn't usable.
export function readWeather(data) {
  const c = data?.current;
  if (!c || !Number.isFinite(c.temperature_2m)) return null;
  const chances = (data.hourly?.precipitation_probability || []).filter(Number.isFinite);
  return {
    temp: Math.round(c.temperature_2m),
    wind: Number.isFinite(c.wind_speed_10m) ? Math.round(c.wind_speed_10m) : null,
    rainChance: chances.length ? Math.max(...chances) : null,
    ...conditionFor(c.weather_code),
  };
}

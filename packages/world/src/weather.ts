import { tool } from "@my-agent/core";
import { ofetch } from "ofetch";
import * as v from "valibot";

const api = ofetch.create({ timeout: 10_000 });

const SKY: [number, string][] = [
	[0, "晴"],
	[1, "大致晴"],
	[2, "多云"],
	[3, "阴"],
	[48, "雾"],
	[57, "毛毛雨"],
	[67, "雨"],
	[77, "雪"],
	[82, "阵雨"],
	[86, "阵雪"],
	[99, "雷雨"],
];

function sky(code: number) {
	const found = SKY.find(([max]) => code <= max);
	if (!found) throw new Error(`Unknown weather code ${code}`);
	return found[1];
}

const two = v.tuple([v.number(), v.number()]);

const Place = v.object({
	name: v.string(),
	latitude: v.number(),
	longitude: v.number(),
	timezone: v.string(),
	country: v.nullish(v.string(), null),
	admin1: v.nullish(v.string(), null),
});

const Places = v.union([
	v.object({ results: v.tuple([Place]) }),
	v.object({ generationtime_ms: v.number() }),
]);

const Forecast = v.object({
	current: v.object({
		temperature_2m: v.number(),
		apparent_temperature: v.number(),
		weather_code: v.number(),
	}),
	daily: v.object({
		temperature_2m_max: two,
		temperature_2m_min: two,
		precipitation_probability_max: two,
		weather_code: two,
	}),
});

export async function outlook(place: string): Promise<string | null> {
	const places = v.parse(
		Places,
		await api("https://geocoding-api.open-meteo.com/v1/search", {
			query: { name: place, count: 1, language: "zh", format: "json" },
		}),
	);
	if (!("results" in places)) return null;
	const [found] = places.results;
	const { current, daily } = v.parse(
		Forecast,
		await api("https://api.open-meteo.com/v1/forecast", {
			query: {
				latitude: found.latitude,
				longitude: found.longitude,
				current: "temperature_2m,apparent_temperature,weather_code",
				daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
				forecast_days: 2,
				timezone: found.timezone,
			},
		}),
	);
	const name = [found.name, found.admin1, found.country].filter((part) => part !== null).join("，");
	const day = (i: 0 | 1, label: string) =>
		`${label}${sky(daily.weather_code[i])} ${daily.temperature_2m_min[i]}–${daily.temperature_2m_max[i]}°C，降水概率 ${daily.precipitation_probability_max[i]}%`;
	return `${name}：现在${sky(current.weather_code)} ${current.temperature_2m}°C（体感 ${current.apparent_temperature}°C）；${day(0, "今天")}；${day(1, "明天")}`;
}

export const weather = tool(
	"weather",
	"Look up the weather now, today and tomorrow in a place, e.g. before asking whether they took an umbrella.",
	v.object({
		place: v.pipe(v.string(), v.nonEmpty(), v.description("City name, e.g. 宁波 or Nottingham")),
	}),
	async ({ place }) => {
		const found = await outlook(place);
		return found === null ? `找不到 ${place}` : found;
	},
);

import { tool } from "@my-agent/core";
import { ofetch } from "ofetch";

const api = ofetch.create({ timeout: 10_000 });
import * as v from "valibot";

const Currency = v.picklist(["EUR", "USD", "CNY", "GBP", "JPY", "CHF", "HKD", "SGD", "CAD", "AUD"]);
type Currency = v.InferOutput<typeof Currency>;

const Rate = v.object({ currency: Currency, day: v.string(), value: v.number() });

const Line = v.pipe(
	v.string(),
	v.transform((line) => line.split(",")),
	v.tuple([
		v.string(),
		v.string(),
		Currency,
		v.string(),
		v.string(),
		v.string(),
		v.pipe(v.string(), v.isoDate()),
		v.pipe(v.string(), v.transform(Number), v.number(), v.minValue(0)),
	]),
	v.transform(([, , currency, , , , day, value]) => ({ currency, day, value })),
);

const Csv = v.pipe(
	v.string(),
	v.transform((csv) => csv.trim().split("\n").slice(1)),
	v.tupleWithRest([Line], Line),
);

const Pair = v.tuple([Rate, Rate]);

export const exchange = tool(
	"exchange",
	"Convert money between currencies at the latest European Central Bank reference rates, e.g. pounds to yuan.",
	v.object({ from: Currency, to: Currency, amount: v.pipe(v.number(), v.minValue(0)) }),
	async ({ from, to, amount }) => {
		if (from === to) return `${amount} ${from}`;
		const codes = [from, to].filter((c) => c !== "EUR");
		const rows = v.parse(
			Csv,
			await api(`https://data-api.ecb.europa.eu/service/data/EXR/D.${codes.join("+")}.EUR.SP00.A`, {
				query: { lastNObservations: 2, detail: "dataonly", format: "csvdata" },
				responseType: "text",
			}),
		);
		const perEuro = (code: Currency) => {
			if (code === "EUR") return { now: 1, before: 1 };
			const [before, latest] = v.parse(
				Pair,
				rows.filter((r) => r.currency === code),
			);
			return { now: latest.value, before: before.value };
		};
		const a = perEuro(from);
		const b = perEuro(to);
		const rate = b.now / a.now;
		const change = (rate / (b.before / a.before) - 1) * 100;
		const day = rows.reduce((x, y) => (y.day > x.day ? y : x)).day;
		return `${amount} ${from} ≈ ${(amount * rate).toFixed(2)} ${to}（${day} 欧洲央行参考价，较前一日 ${change >= 0 ? "+" : ""}${change.toFixed(2)}%）`;
	},
);

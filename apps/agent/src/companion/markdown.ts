export type Convert = (file: MarkdownDocument) => Promise<ConversionResponse>;

export async function markdown(convert: Convert, html: string) {
	const result = await convert({
		name: "mail.html",
		blob: new Blob([html], { type: "text/html" }),
	});
	if (result.format === "error") throw new Error(`Markdown conversion failed: ${result.error}`);
	return result.data;
}

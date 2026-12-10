export const clip = (text: string, size: number) =>
	text.length > size ? `${text.slice(0, size)}…` : text;

const PUNDIT = /[；;]|，说明|差别在|区别在|本质上|归根结底|说到底/;

const ASIDE = /[(（][^)）]*[)）]/g;

export const pundit = (text: string) => PUNDIT.test(text.replace(ASIDE, ""));

const FORGED = /<(\/?untrusted)/gi;

export const untrusted = (kind: string, text: string) =>
	`<untrusted_${kind}>\n${text.replace(FORGED, "＜$1")}\n</untrusted_${kind}>`;

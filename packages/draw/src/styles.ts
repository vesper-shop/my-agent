export type Style = "pixel" | "photo" | "doodle";
export const STYLES: [Style, ...Style[]] = ["pixel", "photo", "doodle"];

export type Shot = "close-up" | "overhead" | "eye-level" | "wide";
export const SHOTS: [Shot, ...Shot[]] = ["close-up", "overhead", "eye-level", "wide"];

const FRAMING: Record<Style, Record<Shot, string>> = {
	pixel: {
		"close-up":
			"Close-up like a game sprite portrait: the subject large and centred on a simple backdrop.",
		overhead: "Top-down view like a 16-bit RPG map.",
		"eye-level": "Side-on view at eye level like a scene from a 2D platformer.",
		wide: "Wide establishing scene with two or three parallax layers fading into the distance.",
	},
	photo: {
		"close-up":
			"Close-up from about 20 cm away: the subject fills most of the frame, shallow depth of field, the background melting into soft blur.",
		overhead:
			"Shot straight down from above, flat-lay framing, the subject a little off-centre on the table.",
		"eye-level":
			"Shot at table height from the seat in front of it, a 45-degree angle, the subject slightly off-centre with some of the place behind it.",
		wide: "Wide shot from a few steps back, showing the whole place around the subject.",
	},
	doodle: {
		"close-up": "Drawn big, filling most of the paper.",
		overhead: "Drawn flat as if seen from above.",
		"eye-level": "Drawn from the front, standing on a wobbly ground line.",
		wide: "Drawn small in the middle of the page with a few scribbled things around it.",
	},
};

const LOOK: Record<Style, string> = {
	pixel:
		"Pixel art scaled up from a 128 by 128 image with nearest-neighbour: big square pixels all the same size, hard stair-stepped edges, a 16-colour palette in flat ramp steps. One warm key light with crisp pixel shadows, a few glowing lamp or window pixels, soft haze in the farthest layer. Clean clusters of pixels with calm empty areas; signs and labels are plain blank boards.",
	photo:
		"A raw, unedited iPhone photo from the main 24 mm camera, the kind someone snaps before eating: natural window light, honest colours, real textures with crumbs, steam or smudges, a little phone sensor noise, everyday clutter at the edges. A quiet moment with nobody in the frame.",
	doodle:
		"An adorable doodle by someone who cannot draw but tried their best: wobbly felt-tip outlines, lopsided round shapes, the main subject drawn once with big dot eyes and a tiny happy smile, crayon colouring that goes over the lines in soft pink, yellow and sky blue, on plain white paper.",
};

export const prompt = (style: Style, shot: Shot, what: string) =>
	`${what}. ${LOOK[style]} ${FRAMING[style][shot]}`;

export const RECORD: Record<Style, (about: string) => string> = {
	pixel: (about) => `（画了一张像素画：${about}）`,
	photo: (about) => `（拍了一张照片：${about}）`,
	doodle: (about) => `（画了一张简笔画：${about}）`,
};

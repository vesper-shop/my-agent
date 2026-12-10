import { defineConfig } from "vite-plus";
import { voidPlugin } from "void";

export default defineConfig(({ command }) => ({
	envDir: command === "build" ? ".void/build-env" : ".",
	plugins: [voidPlugin({ persistTo: process.env.VOID_PERSIST_TO })],
}));

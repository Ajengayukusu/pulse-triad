import { defineConfig } from "vite";

// Local dev serves from "./". The production build is deployed as a GitHub
// Pages project site under /pulse-triad/, so built asset URLs must be rooted
// there. An explicit VITE_BASE always wins.
export default defineConfig(({ command }) => ({
  base: process.env.VITE_BASE ?? (command === "build" ? "/pulse-triad/" : "./"),
}));

import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import * as THREE from "three";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { Resvg } from "@resvg/resvg-js";

const require = createRequire(import.meta.url);
const { createCanvas } = require("canvas");
const directory = process.argv[2] ?? "/work";
const canvas = createCanvas(128, 128);
const context = canvas.getContext("2d");
context.fillStyle = "#ffcc88";
context.fillRect(0, 0, 128, 128);
context.fillStyle = "#111";
context.font = '20px "Noto Sans CJK SC"';
context.fillText("猫猫", 10, 70);
writeFileSync(`${directory}/canvas.png`, canvas.toBuffer("image/png"));

globalThis.document = new JSDOM("<!doctype html><html></html>").window.document;
const scene = new THREE.Scene();
scene.add(
  new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: "#88bbff" })),
);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(2, 2, 3);
camera.lookAt(0, 0, 0);
const renderer = new SVGRenderer();
renderer.domElement.setAttribute("xmlns", "http://www.w3.org/2000/svg");
renderer.setSize(128, 128);
renderer.render(scene, camera);
writeFileSync(`${directory}/three.png`, new Resvg(renderer.domElement.outerHTML).render().asPng());

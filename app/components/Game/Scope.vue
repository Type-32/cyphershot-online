<script setup lang="ts">
import type { Tool } from '~/utils/seats'

/**
 * The Agent's optics over the reconnaissance photograph, drawn by a fragment shader: a periscope (round
 * aperture, lens distortion, colour fringes, crosshair) or a bombsight (glass, drifting clouds and their
 * shadows). Grain, flicker, muzzle flash and impact shockwaves on top. Decoration only: the grid, marks
 * and controls stay in the page above it. Without WebGL the plain photograph shows.
 *
 * The canvas covers the board's whole square; the grid field sits at 14–94 % across and 6–86 % down.
 */
const props = defineProps<{ tool: Tool }>()

const src = '/media/img/aerial.jpg'
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const calm = useCalm()
const failed = ref(false)

const vertex = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
	vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
	gl_Position = vec4(aPos, 0.0, 1.0);
}`

const fragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform sampler2D uPhoto;
uniform float uTime;
uniform float uTool;
uniform float uCalm;
uniform float uFlash; // seconds since the muzzle flash
uniform vec2 uRes;
uniform vec4 uImpacts[4]; // x, y, seconds since it landed, strength
uniform vec2 uLook;
uniform float uK;

const vec4 PHOTO = vec4(0.10, 0.02, 0.98, 0.90);
const vec2 CENTER = vec2(0.54, 0.46);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
	float v = 0.0, a = 0.5;
	for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
	return v;
}
float gray(vec2 uv) {
	vec2 t = (uv - PHOTO.xy) / (PHOTO.zw - PHOTO.xy);
	// Beyond the print: the dark inside of the instrument, faintly textured (no smeared edge pixels).
	if (t.x < 0.0 || t.y < 0.0 || t.x > 1.0 || t.y > 1.0) return 0.05 + 0.04 * noise(uv * 60.0);
	return dot(texture2D(uPhoto, t).rgb, vec3(0.299, 0.587, 0.114));
}
float line(float d, float w) { return 1.0 - smoothstep(0.0, w, abs(d)); }

void main() {
	vec2 uv = vUv;
	float px = 1.5 / uRes.x;

	// Shockwaves: each impact ripples the image outwards and flares for a moment.
	float flare = 0.0;
	for (int i = 0; i < 4; i++) {
		vec4 im = uImpacts[i];
		float t = im.z;
		if (im.w <= 0.0 || t > 1.4) continue;
		vec2 d = uv - im.xy;
		float r = length(d);
		uv += d / (r + 0.0001) * sin(r * 90.0 - t * 26.0) * exp(-r * 8.0) * exp(-t * 3.0) * 0.012 * im.w;
		flare += exp(-t * 6.0) * exp(-r * 12.0) * im.w;
	}

	// The ground bends through a fixed lens (the page places its dots with the same mapping, utils/lens.ts).
	// The instrument sways with the pointer: the housing most, the reticle less, the ground not at all.
	vec2 d = uv - CENTER;
	float r = length(d);
	vec2 house = uv - (CENTER + uLook * 0.04);
	vec2 aim = uv - (CENTER + uLook * 0.025);
	float k = uK * r * r;
	vec3 col;
	if (uTool < 0.5) {
		// Periscope: barrel distortion with red and blue fringes that grow towards the rim.
		float g = gray(CENTER + d * (1.0 + k));
		col = vec3(gray(CENTER + d * (1.0 + k * 1.2)), g, gray(CENTER + d * (1.0 + k * 0.8)));
		col *= vec3(0.93, 1.0, 0.9);
		float R = 0.62;
		float h = length(house);
		col *= 1.0 - 0.45 * smoothstep(R - 0.3, R, h);
		float a = length(aim);
		float hair = max(line(aim.x, px), line(aim.y, px)) * step(0.025, a) * step(a, R - 0.05);
		float ticks = line(mod(aim.x + 0.025, 0.05) - 0.025, px) * step(abs(aim.y), 0.008) * step(a, R - 0.05);
		col = mix(col, vec3(0.02), max(hair, ticks) * 0.7);
		col *= smoothstep(R, R - 0.02, h);
		col += vec3(0.5, 0.45, 0.35) * line(h - R, 0.006) * 0.3;
	} else {
		// Bombsight: curved, hazy glass; clouds drift over the target and drop their shadows on it.
		vec2 ground = CENTER + d * (1.0 + k);
		float g = gray(ground);
		vec2 drift = vec2(uTime * 0.025, -uTime * 0.012);
		float shade = smoothstep(0.48, 0.78, fbm((ground + vec2(0.03, 0.04)) * 3.0 + drift));
		float cloud = smoothstep(0.5, 0.8, fbm(ground * 3.0 + drift)) * 0.6;
		col = mix(vec3(g * (1.0 - shade * 0.4)), vec3(0.93), cloud);
		col = mix(col, vec3(0.72, 0.76, 0.8), 0.1);
		vec2 box = max(abs(house) - vec2(0.4), 0.0);
		col *= 1.0 - smoothstep(0.0, 0.08, length(box)) * 0.75;
		float drop = line(aim.x, px) * step(0.5, fract(uv.y * 30.0));
		float bar = line(aim.y, px) * step(abs(aim.x), 0.2);
		float range = line(mod(aim.y + 0.04, 0.08) - 0.04, px) * step(abs(aim.x), 0.025);
		col = mix(col, vec3(0.03), max(max(drop, bar), range) * 0.6);
	}

	col += (hash(uv * uRes + fract(uTime * 7.0) * 100.0) - 0.5) * mix(0.09, 0.04, uCalm);
	col *= 1.0 + (1.0 - uCalm) * 0.015 * sin(uTime * 61.0);
	col += vec3(1.0, 0.78, 0.5) * min(flare, 1.2) * 0.9;
	col += vec3(1.0, 0.95, 0.85) * exp(-uFlash * 9.0) * 0.6;
	gl_FragColor = vec4(col, 1.0);
}`

let gl: WebGLRenderingContext | null = null
let program: WebGLProgram | null = null
let ready = false
let frame = 0
const started = performance.now()
const now = () => (performance.now() - started) / 1000
// The shader gets each effect's age, not the running clock: 16-bit phone GPUs lose fractions of a large number.
const impacts = new Float32Array(16)
const landedAt = [0, 0, 0, 0]
let nextImpact = 0
let flashAt = -10
const uniforms: Record<string, WebGLUniformLocation | null> = {}
// Where the pointer is, -1–1 from the lens centre; the drawn sway eases towards it.
const target = { x: 0, y: 0 }
const sway = { x: 0, y: 0 }

function compile(type: number, source: string) {
	const shader = gl!.createShader(type)!
	gl!.shaderSource(shader, source)
	gl!.compileShader(shader)
	if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(shader) ?? 'shader')
	return shader
}

function setup() {
	const el = canvas.value
	gl = el?.getContext('webgl', { antialias: false, premultipliedAlpha: false }) ?? null
	if (!el || !gl) return failed.value = true
	try {
		program = gl.createProgram()!
		gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex))
		gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment))
		gl.linkProgram(program)
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link')
	} catch (error) {
		console.warn('Scope shader unavailable', error)
		return failed.value = true
	}
	gl.useProgram(program)
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
	const position = gl.getAttribLocation(program, 'aPos')
	gl.enableVertexAttribArray(position)
	gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
	for (const name of ['uPhoto', 'uTime', 'uTool', 'uCalm', 'uFlash', 'uRes', 'uImpacts', 'uLook', 'uK']) uniforms[name] = gl.getUniformLocation(program, name)
	const image = new Image()
	image.onload = () => {
		if (!gl) return
		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
		// A 768 px photograph is not a power of two: clamp, no mipmaps.
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image)
		ready = true
		draw()
	}
	image.onerror = () => failed.value = true
	image.src = src
	el.addEventListener('webglcontextlost', () => failed.value = true, { once: true })
}

function draw() {
	if (!gl || !ready || !canvas.value) return
	const el = canvas.value
	const scale = Math.min(devicePixelRatio, 2)
	const width = Math.round(el.clientWidth * scale)
	const height = Math.round(el.clientHeight * scale)
	if (!width || !height) return
	if (el.width !== width || el.height !== height) {
		el.width = width
		el.height = height
		gl.viewport(0, 0, width, height)
	}
	const time = now()
	for (let i = 0; i < 4; i++) impacts[i * 4 + 2] = time - landedAt[i]!
	gl.uniform1i(uniforms.uPhoto!, 0)
	gl.uniform1f(uniforms.uTime!, time)
	gl.uniform1f(uniforms.uTool!, props.tool === 'gun' ? 0 : 1)
	gl.uniform1f(uniforms.uCalm!, calm.value ? 1 : 0)
	gl.uniform1f(uniforms.uFlash!, time - flashAt)
	gl.uniform2f(uniforms.uRes!, width, height)
	gl.uniform4fv(uniforms.uImpacts!, impacts)
	const still = calm.value ? 0 : 1
	sway.x += (target.x * still - sway.x) * 0.12
	sway.y += (target.y * still - sway.y) * 0.12
	gl.uniform2f(uniforms.uLook!, sway.x, sway.y)
	gl.uniform1f(uniforms.uK!, lensStrength[props.tool])
	gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
}

// Animate only while on screen and in motion; under "Reduce effects" draw still frames when something changes.
const visible = ref(false)
const page = useDocumentVisibility()
useIntersectionObserver(canvas, ([entry]) => visible.value = !!entry?.isIntersecting)
const running = computed(() => visible.value && page.value === 'visible' && !calm.value && !failed.value)
function loop() {
	draw()
	frame = requestAnimationFrame(loop)
}
watch(running, (on) => {
	cancelAnimationFrame(frame)
	if (on) loop()
	else draw()
})
useResizeObserver(canvas, () => draw())
watch(() => props.tool, () => draw())

onMounted(setup)
onBeforeUnmount(() => {
	cancelAnimationFrame(frame)
	gl?.getExtension('WEBGL_lose_context')?.loseContext()
	gl = null
})

defineExpose({
	/** A shockwave at `x`, `y` (0–1 across the board's square), `strength` 1 for a shell. */
	impact(x: number, y: number, strength = 1) {
		const slot = nextImpact++ % 4
		landedAt[slot] = now()
		impacts.set([x, y, 0, strength], slot * 4)
	},
	/** The gun's muzzle flash lights the whole view. */
	flash() {
		flashAt = now()
	},
	/** Pointer position, -1–1 from the lens centre (0, 0 when it leaves): the scope sways towards it. */
	look(x: number, y: number) {
		target.x = Math.max(-1, Math.min(1, x))
		target.y = Math.max(-1, Math.min(1, y))
	},
})
</script>

<template>
	<div aria-hidden="true">
		<img v-if="failed" :src="src" alt="" class="absolute left-[10%] top-[2%] size-[88%] max-w-none object-cover opacity-90 contrast-125 grayscale">
		<canvas v-show="!failed" ref="canvas" class="size-full" />
	</div>
</template>

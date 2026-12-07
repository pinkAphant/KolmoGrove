import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");

const EXPECTED_MODELS = [
  "grove_pickup.glb",
  "grove_sedan.glb",
  "Teala_Rigged.glb",
  "TurnipWizard_Rigged.glb",
  "ScrapBlacksmith_Rigged.glb",
  "KolmoCrowbar.glb",
  "KolmoBrightSaber.glb",
  "KolmoFightKnucks.glb",
  "rmb_rambutan_treasure_chest.glb",
  "pom_crimson_espresso_lever.glb",
  "mng_neon_mango_arcade_cab.glb",
  "bong_beaker_base.glb",
] as const;

const MAX_CF_ASSET_BYTES = 25 * 1024 * 1024;

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test("KolmoGrove static invariants: zero legacy hooks, zero DecalGeometry, zero fog, zero console brands", () => {
  const sourceFiles = [
    ...walkTsFiles(path.join(ROOT, "src")),
    ...walkTsFiles(path.join(ROOT, "worker")),
  ];
  assert.ok(sourceFiles.length > 0, "expected source files in src/ and worker/");

  const forbiddenCodePatterns: ReadonlyArray<{ label: string; regex: RegExp }> = [
    { label: "useBeforePhysicsStep", regex: /\buseBeforePhysicsStep\b/ },
    { label: "useAfterPhysicsStep", regex: /\buseAfterPhysicsStep\b/ },
    { label: "DecalGeometry", regex: /\bDecalGeometry\b/ },
    { label: "<fog", regex: /<fog\b/ },
    { label: "THREE.Fog", regex: /\bTHREE\.Fog(?:Exp2)?\b/ },
  ];

  const brandRegex = /\b(Dreamcast|Nintendo|PlayStation|Xbox|Sega|N64|PS1|PS2|GameCube)\b/i;

  for (const file of sourceFiles) {
    const text = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    for (const { label, regex } of forbiddenCodePatterns) {
      assert.equal(regex.test(text), false, `${rel} must not reference ${label}`);
    }
    assert.equal(brandRegex.test(text), false, `${rel} must not contain console brand names`);
  }

  for (const docName of ["README.md", "AGENTS.md"]) {
    const docPath = path.join(ROOT, docName);
    const text = fs.readFileSync(docPath, "utf8");
    assert.equal(brandRegex.test(text), false, `${docName} must not contain console brand names`);
  }
});

test("package.json uses published npm packages with zero file: links or symlinks", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    overrides?: Record<string, string>;
  };

  for (const section of [pkg.dependencies, pkg.devDependencies, pkg.overrides]) {
    if (!section) continue;
    for (const [name, version] of Object.entries(section)) {
      assert.equal(version.startsWith("file:"), false, `${name} must not use file: dependency`);
      assert.equal(version.startsWith("link:"), false, `${name} must not use link: dependency`);
    }
  }
});

test("all 8 public/models/*.glb assets exist, have glTF magic header, and fit < 25 MiB", () => {
  const modelsDir = path.join(ROOT, "public", "models");
  for (const name of EXPECTED_MODELS) {
    const full = path.join(modelsDir, name);
    assert.equal(fs.existsSync(full), true, `missing model ${name}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size > 12, `${name} is unexpectedly tiny (${stat.size} bytes)`);
    assert.ok(stat.size < MAX_CF_ASSET_BYTES, `${name} exceeds 25 MiB Cloudflare Assets limit (${stat.size} bytes)`);

    const fd = fs.openSync(full, "r");
    const header = Buffer.alloc(4);
    fs.readSync(fd, header, 0, 4, 0);
    fs.closeSync(fd);
    assert.equal(header.toString("ascii"), "glTF", `${name} must start with glTF binary header`);
  }
});

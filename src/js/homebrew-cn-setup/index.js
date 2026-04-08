#!/usr/bin/env node

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const MIRRORS = {
	aliyun: {
		HOMEBREW_BREW_GIT_REMOTE: "https://mirrors.aliyun.com/homebrew/brew.git",
		HOMEBREW_CORE_GIT_REMOTE:
			"https://mirrors.aliyun.com/homebrew/homebrew-core.git",
		HOMEBREW_CASK_GIT_REMOTE:
			"https://mirrors.aliyun.com/homebrew/homebrew-cask.git",
		HOMEBREW_API_DOMAIN:
			"https://mirrors.aliyun.com/homebrew/homebrew-bottles/api",
		HOMEBREW_BOTTLE_DOMAIN:
			"https://mirrors.aliyun.com/homebrew/homebrew-bottles",
	},
	bfsu: {
		HOMEBREW_BREW_GIT_REMOTE:
			"https://mirrors.bfsu.edu.cn/git/homebrew/brew.git",
		HOMEBREW_CORE_GIT_REMOTE:
			"https://mirrors.bfsu.edu.cn/git/homebrew/homebrew-core.git",
		HOMEBREW_CASK_GIT_REMOTE:
			"https://mirrors.bfsu.edu.cn/git/homebrew/homebrew-cask.git",
		HOMEBREW_API_DOMAIN: "https://mirrors.bfsu.edu.cn/homebrew-bottles/api",
		HOMEBREW_BOTTLE_DOMAIN: "https://mirrors.bfsu.edu.cn/homebrew-bottles",
	},
	tuna: {
		HOMEBREW_BREW_GIT_REMOTE:
			"https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/brew.git",
		HOMEBREW_CORE_GIT_REMOTE:
			"https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/homebrew-core.git",
		HOMEBREW_CASK_GIT_REMOTE:
			"https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/homebrew-cask.git",
		HOMEBREW_API_DOMAIN:
			"https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api",
		HOMEBREW_BOTTLE_DOMAIN:
			"https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles",
	},
};

const MARKER_START = "# >>> HOMEBREW-CN-SETUP >>>";
const MARKER_END = "# <<< HOMEBREW-CN-SETUP <<<";
const HOME = os.homedir();
const STATE_DIR = path.join(HOME, ".homebrew-cn-setup");
const STATE_PATH = path.join(STATE_DIR, "state.json");
const ZSHRC = path.join(HOME, ".zshrc");

function parseArgs(argv) {
	const args = {
		mirror: "aliyun",
		cask: "steipete/tap/codexbar",
		skipUpdate: false,
		dryRun: false,
		rollback: false,
	};
	for (let i = 2; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--skip-update") args.skipUpdate = true;
		else if (arg === "--dry-run") args.dryRun = true;
		else if (arg === "--rollback") args.rollback = true;
		else if (arg === "--mirror") args.mirror = argv[++i];
		else if (arg === "--cask") args.cask = argv[++i];
		else if (arg === "--help" || arg === "-h") {
			printHelp();
			process.exit(0);
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}
	if (!Object.prototype.hasOwnProperty.call(MIRRORS, args.mirror)) {
		throw new Error(`Unsupported mirror: ${args.mirror}`);
	}
	return args;
}

function printHelp() {
	console.log(
		"Usage: index.js [--mirror aliyun|bfsu|tuna] [--cask tap/name] [--skip-update] [--dry-run] [--rollback]",
	);
}

function run(cmd, cmdArgs, { dryRun = false, capture = false } = {}) {
	console.log(`+ ${cmd} ${cmdArgs.join(" ")}`);
	if (dryRun) return "";
	const result = spawnSync(cmd, cmdArgs, {
		encoding: "utf8",
		stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
		env: process.env,
	});
	if (result.status !== 0) {
		const stderr = result.stderr ? result.stderr.trim() : "";
		throw new Error(stderr || `Command failed: ${cmd}`);
	}
	return capture ? result.stdout.trim() : "";
}

function runOptionalCapture(cmd, cmdArgs) {
	const result = spawnSync(cmd, cmdArgs, {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	});
	if (result.status !== 0) return null;
	return result.stdout.trim();
}

function ensureEnv() {
	if (process.platform !== "darwin")
		throw new Error("Only macOS is supported.");
	const hasBrew =
		spawnSync("which", ["brew"], { stdio: "ignore" }).status === 0;
	if (!hasBrew) throw new Error("Homebrew not found in PATH.");
}

function getRepoPaths() {
	const paths = {};
	const brewRepo = runOptionalCapture("brew", ["--repo"]);
	if (brewRepo) paths.brew = brewRepo;
	const coreRepo = runOptionalCapture("brew", ["--repo", "homebrew/core"]);
	if (coreRepo) paths.core = coreRepo;
	const caskRepo = runOptionalCapture("brew", ["--repo", "homebrew/cask"]);
	if (caskRepo) paths.cask = caskRepo;
	return paths;
}

function getOriginRemote(repoPath) {
	if (!fs.existsSync(path.join(repoPath, ".git"))) return null;
	return runOptionalCapture("git", [
		"-C",
		repoPath,
		"remote",
		"get-url",
		"origin",
	]);
}

function removeMarkerBlock(text) {
	const escapedStart = MARKER_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const escapedEnd = MARKER_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const re = new RegExp(`\\n?${escapedStart}[\\s\\S]*?${escapedEnd}\\n?`, "g");
	return `${text.replace(re, "\n").trimEnd()}\n`;
}

function buildMarkerBlock(mirrorEnv) {
	const lines = [MARKER_START, "# Managed by homebrew-cn-setup script"];
	for (const [key, value] of Object.entries(mirrorEnv)) {
		lines.push(`export ${key}="${value}"`);
	}
	lines.push(MARKER_END);
	return `${lines.join("\n")}\n`;
}

function writeZshrcWithMarker(mirrorEnv, dryRun) {
	const existing = fs.existsSync(ZSHRC) ? fs.readFileSync(ZSHRC, "utf8") : "";
	const cleaned = existing ? removeMarkerBlock(existing) : "";
	const block = buildMarkerBlock(mirrorEnv);
	const newContent = cleaned.trim()
		? `${cleaned.trimEnd()}\n\n${block}`
		: block;
	console.log(`+ update ${ZSHRC}`);
	if (!dryRun) fs.writeFileSync(ZSHRC, newContent);
}

function createBackupAndState(mirror, cask, dryRun) {
	const timestamp = new Date()
		.toISOString()
		.replace(/[-:]/g, "")
		.replace(/\..+/, "")
		.replace("T", "-");
	const backupDir = path.join(STATE_DIR, "backups", timestamp);
	const zshrcBackup = path.join(backupDir, "zshrc.bak");
	const repoPaths = getRepoPaths();
	const originRemotes = {};
	for (const [name, repoPath] of Object.entries(repoPaths)) {
		originRemotes[name] = getOriginRemote(repoPath);
	}
	const state = {
		timestamp,
		mirror,
		cask,
		zshrc_path: ZSHRC,
		zshrc_existed: fs.existsSync(ZSHRC),
		zshrc_backup: zshrcBackup,
		repo_paths: repoPaths,
		origin_remotes: originRemotes,
	};
	console.log(`+ create backup dir ${backupDir}`);
	if (!dryRun) {
		fs.mkdirSync(backupDir, { recursive: true });
		if (fs.existsSync(ZSHRC)) fs.copyFileSync(ZSHRC, zshrcBackup);
	}
	return state;
}

function saveState(state, dryRun) {
	console.log(`+ write ${STATE_PATH}`);
	if (dryRun) return;
	fs.mkdirSync(STATE_DIR, { recursive: true });
	fs.writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`);
}

function setRemotes(state, mirrorEnv, dryRun) {
	const mapping = {
		brew: mirrorEnv.HOMEBREW_BREW_GIT_REMOTE,
		core: mirrorEnv.HOMEBREW_CORE_GIT_REMOTE,
		cask: mirrorEnv.HOMEBREW_CASK_GIT_REMOTE,
	};
	for (const [name, repoPath] of Object.entries(state.repo_paths)) {
		const target = mapping[name];
		if (target)
			run("git", ["-C", repoPath, "remote", "set-url", "origin", target], {
				dryRun,
			});
	}
}

function applySetup(args) {
	ensureEnv();
	const mirrorEnv = MIRRORS[args.mirror];
	Object.assign(process.env, mirrorEnv);
	const state = createBackupAndState(args.mirror, args.cask, args.dryRun);
	saveState(state, args.dryRun);
	writeZshrcWithMarker(mirrorEnv, args.dryRun);
	setRemotes(state, mirrorEnv, args.dryRun);
	if (!args.skipUpdate) {
		run("brew", ["update-reset"], { dryRun: args.dryRun });
		run("brew", ["update"], { dryRun: args.dryRun });
	}
	run("brew", ["install", "--cask", args.cask], { dryRun: args.dryRun });
	console.log("Done.");
}

function rollback(args) {
	ensureEnv();
	if (!fs.existsSync(STATE_PATH))
		throw new Error(`State file not found: ${STATE_PATH}`);
	const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
	const hadZshrc = Boolean(state.zshrc_existed);
	const zshrcBackup = state.zshrc_backup;
	if (hadZshrc && zshrcBackup && fs.existsSync(zshrcBackup)) {
		console.log(`+ restore ${ZSHRC} from ${zshrcBackup}`);
		if (!args.dryRun) fs.copyFileSync(zshrcBackup, ZSHRC);
	} else {
		const existing = fs.existsSync(ZSHRC) ? fs.readFileSync(ZSHRC, "utf8") : "";
		const cleaned = existing ? removeMarkerBlock(existing) : "";
		console.log(`+ remove marker block from ${ZSHRC}`);
		if (!args.dryRun) fs.writeFileSync(ZSHRC, cleaned);
	}
	const repoPaths = state.repo_paths || {};
	const remotes = state.origin_remotes || {};
	for (const [name, repoPath] of Object.entries(repoPaths)) {
		if (remotes[name])
			run(
				"git",
				["-C", repoPath, "remote", "set-url", "origin", remotes[name]],
				{ dryRun: args.dryRun },
			);
	}
	console.log("Rollback done.");
}

function main() {
	const args = parseArgs(process.argv);
	if (args.rollback) rollback(args);
	else applySetup(args);
}

main();

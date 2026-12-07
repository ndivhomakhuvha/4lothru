import { Command } from "commander";
import { runValidate } from "./validate.js";
import { runBuild } from "./build.js";
import { runPreview } from "./preview.js";
import { runCheck } from "./check.js";
import { runInit } from "./init.js";
import { runLogin } from "./login.js";
import { runPublish } from "./publish.js";
import { loadEnvFiles } from "./env.js";

loadEnvFiles();

const program = new Command();

program.name("4lothru").description("4lothru CLI").version("0.1.0");

program
  .command("validate")
  .description("Validate all YAML guides under guides/releases/")
  .option("--strict", "Treat guide maintenance warnings as errors")
  .action((options: { strict?: boolean }) => runValidate({ strict: options.strict }));

program
  .command("build")
  .description("Convert YAML guides into static JSON assets under dist/releases/")
  .action(() => runBuild());

program
  .command("check")
  .description("Run guides against an application in a real browser")
  .option("--base-url <url>", "Application under test")
  .option("--guide-base-url <url>", "Where index.json and releases are served")
  .option("--application <name>", "Only run guides for this application")
  .option("--release <name>", "Only run guides in this release")
  .option("--guide <id>", "Only run this guide id")
  .option("--timeout <ms>", "Per-action timeout in milliseconds")
  .option("--headed", "Show the browser")
  .option("--json", "Print a machine-readable report to stdout")
  .action(
    async (options: {
      baseUrl?: string;
      guideBaseUrl?: string;
      application?: string;
      release?: string;
      guide?: string;
      timeout?: string;
      headed?: boolean;
      json?: boolean;
    }) => {
      try {
        const results = await runCheck({
          baseUrl: options.baseUrl,
          guideBaseUrl: options.guideBaseUrl,
          application: options.application,
          release: options.release,
          guide: options.guide,
          timeout: options.timeout === undefined ? undefined : Number(options.timeout),
          headed: options.headed,
          json: options.json,
        });
        if (results.some((result) => result.status !== "passed")) process.exitCode = 1;
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
    },
  );

program
  .command("init")
  .description("Set up 4lothru config, cloud publishing, and a nightly guide health workflow")
  .option("--yes", "Use the detected defaults without prompting")
  .option("--force", "Overwrite existing files")
  .option("--from-install", "Internal: run from the package postinstall hook")
  .option("--cloud", "Configure publishing guides to a 4lothru cloud workspace")
  .option("--api-url <url>", "Cloud API URL for --cloud")
  .option("--api-key <key>", "Workspace API key for --cloud (written to .env.local, not tracked)")
  .action(
    async (options: {
      yes?: boolean;
      force?: boolean;
      fromInstall?: boolean;
      cloud?: boolean;
      apiUrl?: string;
      apiKey?: string;
    }) => {
      try {
        await runInit({
          yes: options.yes,
          force: options.force,
          fromInstall: options.fromInstall,
          cloud: options.cloud,
          cloudApiUrl: options.apiUrl,
          cloudApiKey: options.apiKey,
        });
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
    },
  );

program
  .command("login")
  .description("Sign in and save a workspace API key to .env.local")
  .option("--api-url <url>", "Cloud API URL")
  .option("--email <email>", "Account email")
  .option("--workspace <name>", "Workspace name, slug, or id")
  .action(async (options: { apiUrl?: string; email?: string; workspace?: string }) => {
    try {
      const result = await runLogin({
        apiUrl: options.apiUrl,
        email: options.email,
        workspace: options.workspace,
      });
      console.log(`Signed in to ${result.apiUrl}.`);
      console.log(`Workspace: ${result.workspace.name} (${result.workspace.slug}).`);
      console.log(`Saved GUIDE_CLOUD_API_URL and GUIDE_CLOUD_API_KEY to ${result.envFile}.`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  });

program
  .command("publish")
  .description("Publish guides to a 4lothru cloud workspace")
  .option("--api-url <url>", "Cloud API URL")
  .option("--api-key <key>", "Workspace API key")
  .option("--application <name>", "Only publish guides for this application")
  .option("--release <name>", "Only publish guides in this release")
  .option("--guide <id>", "Only publish this guide id")
  .option("--dry-run", "Print what would be published without sending it")
  .action(async (options: {
    apiUrl?: string;
    apiKey?: string;
    application?: string;
    release?: string;
    guide?: string;
    dryRun?: boolean;
  }) => {
    await runPublish({
      apiUrl: options.apiUrl,
      apiKey: options.apiKey,
      application: options.application,
      release: options.release,
      guide: options.guide,
      dryRun: options.dryRun,
    });
  });

program
  .command("preview")
  .description("Start a local preview server for the viewer")
  .action(() => runPreview());

await program.parseAsync(process.argv);

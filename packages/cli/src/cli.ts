import { Command } from "commander";
import { runValidate } from "./validate.js";
import { runBuild } from "./build.js";
import { runPreview } from "./preview.js";
import { runCheck } from "./check.js";
import { runInit } from "./init.js";
import { runImport } from "./import.js";
import { runApi } from "./api.js";
import { runDev } from "./dev.js";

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
  .command("import <file>")
  .description("Import a recorded YAML or JSON guide into guides/releases/<release>/<id>.yaml")
  .option("--force", "Overwrite an existing guide with the same release and id")
  .option("--guides-root <dir>", "Directory containing release folders (default: guides/releases)")
  .action((file: string, options: { force?: boolean; guidesRoot?: string }) => {
    runImport({ file, force: options.force, guidesRoot: options.guidesRoot });
  });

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
  .description("Set up 4lothru config and a nightly guide health workflow")
  .option("--yes", "Use the detected defaults without prompting")
  .option("--force", "Overwrite existing files")
  .option("--from-install", "Internal: run from the package postinstall hook")
  .action(async (options: { yes?: boolean; force?: boolean; fromInstall?: boolean }) => {
    try {
      await runInit({
        yes: options.yes,
        force: options.force,
        fromInstall: options.fromInstall,
      });
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  });

program
  .command("api")
  .description("Start the local file and short-link API used by the built-in /4lothru viewer")
  .option("--port <port>", "Port to listen on", "4317")
  .option("--host <host>", "Host to bind to", "127.0.0.1")
  .action(async (options: { port?: string; host?: string }) => {
    try {
      await runApi({
        port: options.port === undefined ? undefined : Number(options.port),
        host: options.host,
      });
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  });

program
  .command("dev [command...]")
  .description("Start the local short-link service and run your app dev server")
  .option("--port <port>", "Short-link API port", "4317")
  .option("--host <host>", "Short-link API host", "127.0.0.1")
  .allowUnknownOption(true)
  .allowExcessArguments(true)
  .action(async (command: string[], options: { port?: string; host?: string }) => {
    try {
      const code = await runDev({
        port: options.port === undefined ? undefined : Number(options.port),
        host: options.host,
        command,
      });
      process.exitCode = code;
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  });

program
  .command("preview")
  .description("Start a local preview server for the viewer")
  .action(() => runPreview());

await program.parseAsync(process.argv);

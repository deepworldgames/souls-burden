import { Logger } from "../utils/Logger";
import { CoreEngine, type EngineMountElements } from "./Engine";
import { GameConfig } from "./GameConfig";

export class Game {
  private readonly core: CoreEngine;

  constructor(elements: EngineMountElements) {
    Logger.setMinLevel(GameConfig.logging.defaultLevel);
    this.core = new CoreEngine(elements);
  }

  public async boot(): Promise<void> {
    Logger.info(
      "Game",
      `Booting ${GameConfig.project.title} (${GameConfig.project.module}) — ${GameConfig.project.studio}`
    );

    try {
      await this.core.start();
    } catch (err) {
      const stage = this.core.diagnostics.getCurrentStage();
      this.core.reportFatalBootFailure(stage, err);
      throw err;
    }
  }

  public getEngine(): CoreEngine {
    return this.core;
  }

  public dispose(): void {
    this.core.dispose();
  }
}

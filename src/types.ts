/**
 * Type definitions for the image generation project
 */

export interface ImageGenerationConfig {
  content: string;
  outputPath?: string;
  waitTime?: number;
  headless?: boolean;
  viewport?: {
    width: number;
    height: number;
  };
}

export interface JimengSelectors {
  contentInput: string;
  generateButton: string;
  imageSelector: string;
  downloadLink?: string;
}

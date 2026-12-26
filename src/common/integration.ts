import type { Id } from './contracts';
import type { SerialConfig } from './serial';
import type { OutputFormat, RenderOutput } from './render';

export type Channel = 'web' | 'android' | 'api';
export type InputMode = 'records' | 'data' | 'both';

export interface Scene {
  code: string;
  name: string;
  enabled: boolean;
  typeCode: string;
  collectionName: string;
  printMode: 'auto' | 'manual' | 'fixed';
  templateCodes: string[];
  serial?: SerialConfig;
  input: InputMode;
  dataFields: string[];
  printServer?: boolean;
  preview: boolean;
  previewFields: string[];
  formats: OutputFormat[];
  copies: number;
  copiesField: string;
  count: boolean;
  dpi: 203 | 300 | 600;
  scope: 'label' | 'sheet';
  revision: number;
}

export type PublicScene = Pick<
  Scene,
  | 'code'
  | 'name'
  | 'typeCode'
  | 'printMode'
  | 'printServer'
  | 'preview'
  | 'input'
  | 'formats'
  | 'dpi'
  | 'scope'
  | 'revision'
  | 'count'
  | 'collectionName'
  | 'previewFields'
>;
export function inputCollection(scene: Pick<Scene, 'serial' | 'collectionName'>) {
  return scene.serial?.sourceCollection ?? scene.collectionName;
}

export type PrintInput = {
  sceneCode?: string;
  typeCode?: string;
  templateCode?: string;
  recordIds?: Id[];
  data?: Record<string, unknown> | Record<string, unknown>[];
  requestId?: string;
  timeZone?: string;
  output?: Partial<RenderOutput>;
};

export interface JobStatus {
  jobId: string;
  requestId: string;
  sceneCode: string;
  action: 'issue' | 'render' | 'submit';
  status: 'processing' | 'completed' | 'failed';
  result?: {
    batchId?: Id;
    pageCount?: number;
    copies: number;
    templates: { code: string; publishedVersion?: number }[];
  };
  errorStatus?: number;
}

export const integrationCode = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
export const requestIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/;

/// <reference types="vite/client" />

import type { TenkaichiAPI } from '../shared/types';

declare global {
  interface Window {
    tenkaichi?: TenkaichiAPI;
  }
}

export {};

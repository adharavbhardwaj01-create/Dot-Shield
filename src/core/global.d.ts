import type { OverlayApi, SensorApi, UiApi } from './api';
declare global {
  interface Window {
    sensorApi: SensorApi;
    uiApi: UiApi;
    overlayApi: OverlayApi;
  }
}
export {};

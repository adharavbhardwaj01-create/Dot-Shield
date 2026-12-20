import { contextBridge, ipcRenderer } from 'electron';
import type { OverlayApi, SensorApi, UiApi, SensorReady, UiAction, UiState } from '../core/api';
import type { Observation, Scene, Settings, Tuning } from '../core/types';

const on = <T>(ch: string, cb: (v: T) => void) =>
  void ipcRenderer.on(ch, (_e, v: T) => cb(v));

const sensorApi: SensorApi = {
  onStart: cb => on<void>('sensor:start', cb),
  onStop: cb => on<void>('sensor:stop', cb),
  onTuning: cb => on<Tuning>('sensor:tuning', cb),
  ready: (r: SensorReady) => ipcRenderer.send('sensor:ready', r),
  obs: (o: Observation) => ipcRenderer.send('sensor:obs', o),
  beat: () => ipcRenderer.send('sensor:beat'),
  fail: (msg: string) => ipcRenderer.send('sensor:fail', msg)
};

const uiApi: UiApi = {
  onState: cb => on<UiState>('ui:state', cb),
  get: () => ipcRenderer.invoke('ui:get') as Promise<UiState>,
  set: (p: Partial<Settings>) => ipcRenderer.send('ui:set', p),
  act: (a: UiAction) => ipcRenderer.send('ui:act', a),
  resize: (h: number) => ipcRenderer.send('ui:resize', h)
};

const overlayApi: OverlayApi = {
  onScene: cb => on<Scene>('overlay:scene', cb)
};

contextBridge.exposeInMainWorld('sensorApi', sensorApi);
contextBridge.exposeInMainWorld('uiApi', uiApi);
contextBridge.exposeInMainWorld('overlayApi', overlayApi);

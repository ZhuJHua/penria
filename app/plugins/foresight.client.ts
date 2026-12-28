import { ForesightManager } from "js.foresight";

export default defineNuxtPlugin(() => {
  ForesightManager.initialize({
    trajectoryPredictionTime: 100,
    defaultHitSlop: 8,
    enableMousePrediction: true,
    enableTabPrediction: true,
    // Keep scroll prediction off so scrolling past long lists or archives never triggers request storms.
    enableScrollPrediction: false,
    touchDeviceStrategy: "onTouchStart",
    minimumConnectionType: "3g",
    setDataAttributes: false,
  });
});

/* 主播提词器 · 敲击识别（加速度计）
 * 原理：计算相邻两帧加速度的差值（冲击量），敲桌子会产生尖锐的冲击峰。
 * 两个峰的间隔在 [minGap, maxGap] 内 => 判定为“连敲两下”。
 */
'use strict';
window.Knock = (() => {
  const K = {
    threshold: 0.6,   // 冲击量阈值（m/s²）
    minGap: 110,      // 同一下敲击的余震过滤（ms）
    maxGap: 650,      // 两下之间最长间隔（ms）
    cooldown: 800,    // 触发后冷却（ms）
    detect: true,
    running: false,
    lastEventAt: 0,
    onDouble: null,
    onPeak: null,
    onSample: null
  };
  let prev = null, lastPeak = 0, cooldownUntil = 0;

  K.isSupported = () => typeof window.DeviceMotionEvent !== 'undefined';
  K.needsPermission = () => K.isSupported() && typeof DeviceMotionEvent.requestPermission === 'function';

  /** 必须在用户点击事件里直接调用（iOS 要求） */
  K.requestPermission = async () => {
    if (!K.isSupported()) return false;
    if (K.needsPermission()) {
      try { return (await DeviceMotionEvent.requestPermission()) === 'granted'; }
      catch (e) { return false; }
    }
    return true;
  };

  function handler(e) {
    const a = (e.acceleration && e.acceleration.x != null) ? e.acceleration : e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    const now = performance.now();
    K.lastEventAt = now;
    if (prev) {
      const v = Math.hypot(a.x - prev.x, a.y - prev.y, a.z - prev.z);
      if (K.onSample) K.onSample(v, now);
      if (K.detect) detect(v, now);
    }
    prev = { x: a.x, y: a.y, z: a.z };
  }

  function detect(v, now) {
    if (now < cooldownUntil || v < K.threshold) return;
    const gap = now - lastPeak;
    if (gap < K.minGap) return;                 // 同一下的余震
    if (lastPeak && gap <= K.maxGap) {
      lastPeak = 0;
      cooldownUntil = now + K.cooldown;
      if (K.onPeak) K.onPeak(v, now);
      if (K.onDouble) K.onDouble();
      return;
    }
    lastPeak = now;
    if (K.onPeak) K.onPeak(v, now);
  }

  K.start = () => {
    if (K.running) return;
    prev = null; lastPeak = 0; cooldownUntil = 0; K.lastEventAt = 0;
    window.addEventListener('devicemotion', handler);
    K.running = true;
  };
  K.stop = () => {
    window.removeEventListener('devicemotion', handler);
    K.running = false; prev = null;
  };
  K.reset = () => { lastPeak = 0; cooldownUntil = 0; };

  /* 灵敏度(0-100) <-> 阈值，对数映射：0 => 4.0，100 => 0.04 */
  K.sensToThr = s => +(4 * Math.pow(10, -2 * s / 100)).toFixed(4);
  K.thrToSens = t => Math.max(0, Math.min(100, Math.round(-50 * Math.log10(t / 4))));

  return K;
})();

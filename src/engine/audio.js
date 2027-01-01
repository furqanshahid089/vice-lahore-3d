/**
 * Lightweight Web Audio Coastal Radio & Foley Synthesizer
 * Zero external audio files needed — runs cleanly in every browser after user gesture.
 */
export function createAudioEngine() {
  const stations = [
    { name: 'VICE FM', track: 'SUNSET WAVE', bpm: 102, bass: [110, 110, 87.3, 98], pad: [220, 261.6, 329.6] },
    { name: 'COAST 98.5', track: 'LO-FI PALM', bpm: 84, bass: [130.8, 116.5, 103.8, 98], pad: [261.6, 311.1, 392.0] },
    { name: 'DRIFT 104', track: 'NIGHT RUN', bpm: 118, bass: [82.4, 82.4, 98, 110], pad: [164.8, 246.9, 329.6] },
    { name: 'COKE STUDIO FM', track: 'TERE BINA', bpm: 76, bass: [146.8, 130.8, 110, 123.5], pad: [293.7, 349.2, 440.0] },
    { name: 'PUNJAB RADIO', track: 'BHANGRA BEAT', bpm: 136, bass: [98, 110, 130.8, 110], pad: [196, 246.9, 329.6] },
    { name: 'PINDI BOYS 105', track: 'GULBERG DRIP', bpm: 142, bass: [73.4, 73.4, 87.3, 98], pad: [146.8, 220, 293.7] },
    { name: 'LAHORE FM 89', track: 'DESI GROOVES', bpm: 94, bass: [87.3, 87.3, 98, 110], pad: [174.6, 220, 261.6] },
    { name: 'RADIO OFF', track: 'AMBIENT COAST', bpm: 0, bass: [], pad: [] },
  ];

  let ctx = null;
  let masterGain = null;
  let engineOsc = null;
  let engineGain = null;
  let stationIdx = 0;
  let playing = false;
  let beatTimer = 0;
  let step = 0;

  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.22;
    masterGain.connect(ctx.destination);

    // Subtle engine hum node (only audible when driving)
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 60;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 260;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0;
    engineOsc.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);
    engineOsc.start();
    playing = true;
  }

  function cycleStation() {
    if (!ctx) unlock();
    stationIdx = (stationIdx + 1) % stations.length;
    playing = stations[stationIdx].bpm > 0;
    step = 0;
    return stations[stationIdx];
  }

  function getStation() {
    return { ...stations[stationIdx], playing: playing && stations[stationIdx].bpm > 0 };
  }

  function playNote(freq, dur, type = 'triangle', vol = 0.16) {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function playImpact(intensity = 0.5) {
    if (!ctx) return;
    playNote(85 + Math.random() * 20, 0.16, 'sawtooth', Math.min(0.28, intensity * 0.25));
  }

  function playVault() {
    if (!ctx) return;
    playNote(190, 0.11, 'sine', 0.11);
  }

  function playDryClick() {    if (!ctx) return;
    playNote(1200, 0.04, 'square', 0.06);
  }

  function playGunshot(weaponName) {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    // Sharp noise burst for gunshot
    const bufSize = ctx.sampleRate * 0.12;
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      const env = Math.exp(-i / (bufSize * (weaponName === 'COAST SMG' ? 0.08 : 0.14)));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = weaponName === 'COAST SMG' ? 420 : 280;
    filter.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(weaponName === 'COAST SMG' ? 0.14 : 0.22, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(now);
    src.stop(now + 0.14);
    // Sharp crack transient
    playNote(weaponName === 'COAST SMG' ? 180 : 120, 0.06, 'sawtooth', 0.08);
  }

  // Siren oscillator (lazy-init when needed)
  let sirenOsc = null;
  let sirenGain = null;
  let sirenLfo = null;

  function setSiren(active) {
    if (!ctx) return;
    if (active && !sirenOsc) {
      sirenOsc = ctx.createOscillator();
      sirenOsc.type = 'sawtooth';
      sirenOsc.frequency.value = 480;
      sirenLfo = ctx.createOscillator();
      sirenLfo.type = 'sine';
      sirenLfo.frequency.value = 1.6;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 160;
      sirenLfo.connect(lfoGain);
      lfoGain.connect(sirenOsc.frequency);
      const sirenFilter = ctx.createBiquadFilter();
      sirenFilter.type = 'bandpass';
      sirenFilter.frequency.value = 600;
      sirenFilter.Q.value = 1.2;
      sirenGain = ctx.createGain();
      sirenGain.gain.value = 0.0;
      sirenOsc.connect(sirenFilter);
      sirenFilter.connect(sirenGain);
      sirenGain.connect(masterGain);
      sirenOsc.start();
      sirenLfo.start();
    }
    if (sirenGain && ctx) {
      sirenGain.gain.setTargetAtTime(active ? 0.045 : 0.0, ctx.currentTime, 0.3);
    }
  }

  // Ambient city sounds — honk, distant crowd hum
  let ambientTimer = 0;
  function playAmbient(dt, inCity) {
    if (!ctx || !inCity) return;
    ambientTimer -= dt;
    if (ambientTimer > 0) return;
    ambientTimer = 3.5 + Math.random() * 6;
    // Random honk
    if (Math.random() > 0.4) {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 220 + Math.random() * 80;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(0.028, now + 0.04);
      g.gain.setValueAtTime(0.028, now + 0.18 + Math.random() * 0.3);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 500;
      osc.connect(f);
      f.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.7);
    }
  }

  function update(dt, inVehicle, speed, rpm, inCity = true) {
    if (!ctx || !playing) {
      if (engineGain && ctx) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
      return;
    }

    // Engine hum tracks RPM smoothly
    if (engineOsc && engineGain) {
      const targetFreq = inVehicle ? 52 + rpm * 125 + speed * 1.1 : 45;
      const targetVol = inVehicle ? 0.075 + rpm * 0.085 : 0.0;
      engineOsc.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.06);
      engineGain.gain.setTargetAtTime(targetVol, ctx.currentTime, 0.08);
    }

    playAmbient(dt, inCity);

    const st = stations[stationIdx];
    if (st.bpm <= 0) return;

    const stepDur = 60 / st.bpm / 2; // 8th notes
    beatTimer += dt;
    if (beatTimer >= stepDur) {
      beatTimer -= stepDur;
      const barStep = step % 8;
      // Warm synthwave bass pulse
      if (barStep % 2 === 0) {
        const bFreq = st.bass[Math.floor((step / 8) % st.bass.length)];
        playNote(bFreq, stepDur * 1.6, 'sawtooth', 0.075);
      }
      // Soft atmospheric golden-hour chord pad
      if (step % 16 === 0) {
        st.pad.forEach((pFreq, i) => {
          playNote(pFreq * (step % 32 === 0 ? 1 : 1.06), stepDur * 12, 'triangle', 0.045 - i * 0.008);
        });
      }
      step++;
    }
  }

  function playCash() {
    if (!ctx) return;
    playNote(880, 0.08, 'sine', 0.14);
    setTimeout(() => playNote(1174, 0.14, 'sine', 0.12), 60);
  }

  function playMelee() {
    if (!ctx) return;
    playNote(135, 0.09, 'triangle', 0.18);
  }

  function playThunder() {
    if (!ctx) return;
    playNote(48, 1.1, 'sawtooth', 0.24);
  }

  let screechTimer = 0;
  function setTireScreech(active, dt) {
    if (!ctx || !active) return;
    screechTimer -= dt;
    if (screechTimer <= 0) {
      screechTimer = 0.11;
      playNote(920 + Math.random() * 140, 0.1, 'sawtooth', 0.032);
    }
  }

  let voiceCooldown = 0;
  function playNpcVoice(phrase = 'Oye bach ke!') {
    voiceCooldown = Math.max(0, voiceCooldown - 1);
    if (typeof window === 'undefined' || !window.speechSynthesis || voiceCooldown > 0) return;
    voiceCooldown = 2;
    try {
      const u = new SpeechSynthesisUtterance(phrase);
      u.rate = 1.15;
      u.pitch = 0.95 + Math.random() * 0.2;
      u.volume = 0.35;
      window.speechSynthesis.speak(u);
    } catch { /* ignore */ }
  }

  return { unlock, cycleStation, getStation, playImpact, playVault, playGunshot, playDryClick, setSiren, playAmbient, playCash, playMelee, playThunder, setTireScreech, playNpcVoice, playFootstep, update };

  function playFootstep(surfaceType) {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const freq = surfaceType === 'concrete' ? 180 : surfaceType === 'gravel' ? 120 : 200;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq + Math.random() * 40;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.018, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 300;
    osc.connect(f); f.connect(g); g.connect(masterGain);
    osc.start(now); osc.stop(now + 0.06);
  }
}

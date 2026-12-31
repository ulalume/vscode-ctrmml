import { startAudioOnGestures, startPreview } from "ctrmml-panels/audio/playback";
import { PreviewSynth } from "ctrmml-panels/audio/preview-synth";

/** The synth of the page. It is heard once the page was clicked or typed in. */
export function startSynth(): PreviewSynth {
  const synth = new PreviewSynth();
  void synth.init().then(() => startPreview());
  startAudioOnGestures();
  return synth;
}

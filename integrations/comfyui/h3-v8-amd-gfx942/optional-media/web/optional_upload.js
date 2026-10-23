import { app } from "../../scripts/app.js";

// Core UploadImage scans required inputs only. Keep server-side media fields
// optional, while adding its standard upload widget to these three node UIs.
app.registerExtension({
  name: "H3.OptionalMedia.Upload",
  beforeRegisterNodeDef(_nodeType, nodeData) {
    if (!["H3OptionalImage", "H3OptionalVideo", "H3OptionalAudio"].includes(nodeData.name)) return;
    const inputs = nodeData.input;
    const media = Object.entries(inputs?.optional ?? {}).find(([, spec]) =>
      spec[1]?.image_upload || spec[1]?.video_upload || spec[1]?.audio_upload
    );
    if (!media) return;
    const [name, spec] = media;
    // Append after the file combo so the native widget can find it.
    if (spec[1].audio_upload) {
      inputs.optional.audioUI ??= ["AUDIO_UI", {}];
      inputs.optional.upload ??= ["AUDIOUPLOAD", {}];
    } else {
      inputs.optional.upload ??= ["IMAGEUPLOAD", { ...spec[1], imageInputName: name }];
    }
  },
});

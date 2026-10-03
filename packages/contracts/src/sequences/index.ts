import { Type, ReferenceSchema, type Static } from '../common/index.js';
const Time = Type.Number({ minimum: 0, maximum: 1200 });
const Duration = Type.Number({ exclusiveMinimum: 0, maximum: 1200 });
const Color = Type.String({ pattern: '^#[0-9a-fA-F]{6}$' });
const Position = Type.Number({ minimum: 0, maximum: 1 });
export const SequenceSoundCueSchema = Type.Object({ cueRef: ReferenceSchema,
  kind: Type.Union([Type.Literal('dialogue'), Type.Literal('effect'), Type.Literal('ambience'), Type.Literal('music')]),
  atSeconds: Type.Number({ minimum: 0, maximum: 1200 }), description: Type.String({ minLength: 1, maxLength: 500 }),
  speakerRef: Type.Optional(ReferenceSchema), spokenText: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
}, { additionalProperties: false });
export const SubtitleSchema = Type.Object({ subtitleRef: ReferenceSchema, atSeconds: Time, durationSeconds: Duration,
  text: Type.String({ minLength: 1, maxLength: 1000 }),
}, { additionalProperties: false });
const GraphicBase = { graphicRef: ReferenceSchema, atSeconds: Time, durationSeconds: Duration, x: Position, y: Position };
export const TextGraphicSchema = Type.Object({ ...GraphicBase, kind: Type.Literal('text'), text: Type.String({ minLength: 1, maxLength: 1000 }),
  fontSize: Type.Integer({ minimum: 12, maximum: 160 }), color: Color,
}, { additionalProperties: false });
export const ImageGraphicInputSchema = Type.Object({ ...GraphicBase, kind: Type.Literal('image'),
  source: Type.Union([Type.Literal('character'), Type.Literal('studio')]), assetRef: ReferenceSchema,
  width: Type.Number({ exclusiveMinimum: 0, maximum: 1 }),
}, { additionalProperties: false });
export const ImageGraphicSchema = Type.Object({ ...ImageGraphicInputSchema.properties,
  sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), mimeType: Type.Union([Type.Literal('image/png'), Type.Literal('image/jpeg'), Type.Literal('image/webp')]),
}, { additionalProperties: false });
export const AudioOverlaySchema = Type.Object({ audioRef: ReferenceSchema, assetRef: ReferenceSchema,
  atSeconds: Time, sourceInSeconds: Time, durationSeconds: Duration, gain: Type.Number({ minimum: 0, maximum: 2 }),
}, { additionalProperties: false });
const PostBase = { subtitles: Type.Array(SubtitleSchema, { maxItems: 200 }),
  subtitleStyle: Type.Object({ fontSize: Type.Integer({ minimum: 12, maximum: 160 }), color: Color,
    position: Type.Union([Type.Literal('bottom'), Type.Literal('center'), Type.Literal('top')]) }, { additionalProperties: false }),
  audioOverlays: Type.Array(AudioOverlaySchema, { maxItems: 32 }),
  originalAudioGain: Type.Number({ minimum: 0, maximum: 2 }),
};
export const SequencePostInputSchema = Type.Object({ ...PostBase,
  graphics: Type.Array(Type.Union([TextGraphicSchema, ImageGraphicInputSchema]), { maxItems: 50 }),
}, { additionalProperties: false });
export const SequencePostSchema = Type.Object({ ...PostBase,
  graphics: Type.Array(Type.Union([TextGraphicSchema, ImageGraphicSchema]), { maxItems: 50 }),
}, { additionalProperties: false });
export type SequencePostInput = Static<typeof SequencePostInputSchema>;
export type SequencePost = Static<typeof SequencePostSchema>;

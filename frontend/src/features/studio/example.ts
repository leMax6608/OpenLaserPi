import type { Design } from './model'
import type { Translate } from '../../locales'

export function exampleDesign(sample: Design, t: Translate): Design {
  return {
    ...sample,
    name: t('guideCompass'),
    notes: t('guideDemoNotes'),
    objects: sample.objects.map((o) => ({ ...o, name: t('guide.' + o.id) })),
    layers: sample.layers.map((l) => ({ ...l, name: t('guide.' + l.id) })),
  }
}

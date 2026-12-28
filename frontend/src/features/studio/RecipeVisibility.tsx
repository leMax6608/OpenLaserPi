import { useLang } from '../../locales'

export function RecipeVisibility({
  personal,
  change,
}: {
  personal: boolean
  change?: (personal: boolean) => void
}) {
  const { t } = useLang()
  return (
    <div className="recipe-library">
      {change ? (
        <select
          aria-label={t('materialLibrary')}
          value={personal ? 'personal' : 'workshop'}
          onChange={(event) => change(event.target.value === 'personal')}
        >
          <option value="personal">{t('personalLibrary')}</option>
          <option value="workshop">{t('workshopLibrary')}</option>
        </select>
      ) : (
        <b>{t(personal ? 'personalLibrary' : 'workshopLibrary')}</b>
      )}
      <small>
        {t(personal ? 'materialPersonalHelp' : 'materialWorkshopHelp')}
        {!change && ' ' + t('materialCopyHelp')}
      </small>
    </div>
  )
}

import { instanceCustomization } from '@/shared/lib/instance-customization'

export function skillHasDocxTemplate(skillId: string): boolean {
  return instanceCustomization().docxSkillIds.includes(skillId)
}

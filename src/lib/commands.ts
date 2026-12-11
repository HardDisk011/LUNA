export interface SlashCommand {
  command: string
  label: string
  description: string
  prompt?: string
  action?: 'studio' | 'quiz' | 'open' | 'clear'
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    command: '/riassumi',
    label: 'Riassumi',
    description: 'Punti chiave del documento allegato',
    prompt: 'Riassumi il documento allegato in 5 punti chiave, in modo semplice.',
  },
  {
    command: '/quiz',
    label: 'Quiz',
    description: 'Domande a scelta multipla dal documento',
    action: 'quiz',
  },
  {
    command: '/studio',
    label: 'Studio',
    description: 'Flashcard dal documento',
    action: 'studio',
  },
  {
    command: '/aperte',
    label: 'Domande aperte',
    description: 'Risposte scritte valutate dall’AI',
    action: 'open',
  },
  {
    command: '/traduci',
    label: 'Traduci',
    description: 'Traduzione italiana naturale',
    prompt: 'Traduci in italiano in modo naturale il testo seguente: ',
  },
  {
    command: '/codice',
    label: 'Codice',
    description: 'Genera codice con spiegazione',
    prompt: 'Scrivi il codice per ',
  },
  {
    command: '/pulisci',
    label: 'Pulisci',
    description: 'Cancella la chat corrente',
    action: 'clear',
  },
]

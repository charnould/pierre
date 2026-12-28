const QUICK = '👍 👏 👋 ❤️ 😂 😊 🎉' as const
const GRID =
  '🤩 🥳 😊 🙂 😅 😂 😎 😉 😜 😬 😮 😳 🤔 😔 😢 😭 😱 👍 👏 👋 🙌 🙏 💪 🤘 ✊ 👎 ✌️ 👉 ☝️ ✋ 🎉 ✨ ❤️ 💯 👀 💩 ☀️ 🌙 💥 🔥 🎂 🍴 💰 🥇 🚨 💡 🛠️ 📈 ✅ 📢' as const

type Split<S extends string, Acc = never> = S extends `${infer H} ${infer T}`
  ? Split<T, Acc | H>
  : Acc | S

export type ActivityBoostEmoji = Split<typeof GRID>
export const ACTIVITY_BOOST_QUICK_EMOJIS = QUICK.split(' ') as readonly ActivityBoostEmoji[]
export const ACTIVITY_BOOST_EMOJIS = GRID.split(' ') as readonly ActivityBoostEmoji[]

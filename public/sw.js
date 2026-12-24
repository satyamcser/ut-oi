// Only for notifications. It never stores the game, so updates always arrive.
const SAYS = {
  text: 'sent you a message',
  photo: 'sent you a photo',
  gif: 'sent you a GIF',
  sticker: 'sent you a sticker',
  voice: 'sent you a voice message',
  video: 'sent you a video',
  postcard: 'left something in the album',
  reply: 'wrote a reply',
  question: 'has a language question for you',
  challenge: 'challenged you to a game',
  moment: 'invited you to a little moment',
  answer: 'answered your invitation',
  story: 'added a line to a story',
  cafe: 'changed something at your café',
  daily: 'answered today’s question',
  dayphoto: 'added a photo of the day',
}
const CHAT = ['text', 'photo', 'gif', 'sticker', 'voice', 'video']

// Says who and what kind, never what was written: it can show on a locked screen.
self.addEventListener('push', (event) => {
  let d = {}
  try {
    d = event.data.json()
  } catch {
    /* an empty alert still says something is new */
  }
  const chat = CHAT.includes(d.what)
  event.waitUntil(
    self.registration.showNotification('Út ơi!', {
      body: `${d.who || 'Someone'} ${SAYS[d.what] || 'has something new for you'}.`,
      icon: 'apple-touch-icon.png',
      tag: chat ? 'chat' : d.what || 'news', // many messages stay one alert
      renotify: true,
      data: chat ? '#chat' : '',
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const where = `./${event.notification.data || ''}`
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
      if (!open[0]) return self.clients.openWindow(where)
      if (event.notification.data) open[0].postMessage(event.notification.data)
      return open[0].focus()
    }),
  )
})

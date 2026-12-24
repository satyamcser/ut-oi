// Only for notifications. It never stores the game, so updates always arrive.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => (open[0] ? open[0].focus() : self.clients.openWindow('./'))),
  )
})

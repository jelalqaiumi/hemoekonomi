// Laddas före servern i ett barn. Windows kan inte skicka SIGTERM till en process, så
// testet skickar ett meddelande och signalens lyssnare körs inne i barnet.
process.once('message', () => process.emit('SIGTERM'));

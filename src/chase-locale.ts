export const LOCALES = ['en', 'es', 'it', 'zh', 'ru', 'de', 'fr'] as const
export type Locale = typeof LOCALES[number]

export const languageNames: Record<Locale, string> = {
  en: 'English', es: 'Español', it: 'Italiano', zh: '简体中文', ru: 'Русский', de: 'Deutsch', fr: 'Français'
}

type Translations = readonly [string, string, string, string, string, string, string]
const text = {
  intro: [
    'We found the portal monster!\nNow we face it...',
    '¡Encontramos al monstruo de los portales!\nAhora solo queda enfrentarlo...',
    'Abbiamo trovato il mostro dei portali!\nOra dobbiamo affrontarlo...',
    '我们找到传送门怪兽了！\n现在只剩下和它对决了……',
    'Мы нашли монстра порталов!\nТеперь осталось сразиться с ним…',
    'Wir haben das Portalmonster gefunden!\nJetzt müssen wir uns ihm stellen …',
    'On a trouvé le monstre des portails !\nIl ne reste plus qu’à l’affronter…'
  ],
  play: ['Play', 'Jugar', 'Gioca', '开始游戏', 'Играть', 'Spielen', 'Jouer'],
  leaderboard: ['Leaderboard', 'Clasificación', 'Classifica', '排行榜', 'Рейтинг', 'Bestenliste', 'Classement'],
  language: ['Language', 'Idioma', 'Lingua', '语言', 'Язык', 'Sprache', 'Langue'],
  pauseMenu: ['Pause', 'Pausa', 'Pausa', '暂停', 'Пауза', 'Pause', 'Pause'],
  testRun: ['Test run · Unranked', 'Partida de prueba · Sin ranking', 'Partita di prova · Fuori classifica', '测试模式 · 不计排名', 'Тестовый бой · Вне рейтинга', 'Testlauf · Ohne Rangliste', 'Partie test · Hors classement'],
  paused: ['Paused', 'En pausa', 'In pausa', '已暂停', 'Пауза', 'Pausiert', 'En pause'],
  resume: ['Continue', 'Continuar', 'Continua', '继续', 'Продолжить', 'Fortsetzen', 'Continuer'],
  confirmMenu: ['Return to the main menu?', '¿Volver al menú de inicio?', 'Tornare al menu principale?', '返回主菜单？', 'Вернуться в главное меню?', 'Zurück zum Hauptmenü?', 'Revenir au menu principal ?'],
  yes: ['Yes', 'Sí', 'Sì', '是', 'Да', 'Ja', 'Oui'],
  homeDialogue: ['Now we can go back home', 'Ahora podemos volver a casa', 'Ora possiamo tornare a casa', '现在我们可以回家了', 'Теперь мы можем вернуться домой', 'Jetzt können wir nach Hause zurück', 'On peut rentrer à la maison maintenant'],
  crystalCharging: ['Charging crystal energy…', 'Cargando energía del cristal…', 'Carica del cristallo…', '正在吸收水晶能量…', 'Заряжаемся от кристалла…', 'Kristallenergie wird geladen…', 'Énergie du cristal en charge…'],
  throwCharged: ['Charged throw', 'Lanzar con carga', 'Lancio carico', '能量投掷', 'Бросок с зарядом', 'Energiewurf', 'Lancer chargé'],
  energyReady: ['Energy ready', 'Energía lista', 'Energia pronta', '能量已就绪', 'Заряд готов', 'Energie bereit', 'Énergie prête'],
  no: ['No', 'No', 'No', '否', 'Нет', 'Nein', 'Non'],
  skip: ['Skip', 'Saltar', 'Salta', '跳过', 'Пропустить', 'Überspringen', 'Passer'],
  victory: ['Victory!', '¡Victoria!', 'Vittoria!', '胜利！', 'Победа!', 'Sieg!', 'Victoire !'],
  defeat: ['Out of health', 'Sin vida', 'Salute esaurita', '生命值耗尽', 'Здоровье на нуле', 'Keine Leben mehr', 'Plus de vie'],
  tryAgain: ['We can always try again.', 'Siempre podemos volver a intentarlo.', 'Possiamo sempre riprovarci.', '我们随时可以再试一次。', 'Всегда можно попробовать снова.', 'Wir können es jederzeit noch einmal versuchen.', 'On peut toujours réessayer.'],
  retry: ['Try again', 'Reintentar', 'Riprova', '重试', 'Попробовать снова', 'Erneut versuchen', 'Réessayer'],
  menu: ['Back to menu', 'Volver al menú', 'Torna al menu', '返回菜单', 'В меню', 'Zurück zum Menü', 'Retour au menu'],
  score: ['Score', 'Puntaje', 'Punteggio', '分数', 'Очки', 'Punkte', 'Score'],
  time: ['Time', 'Tiempo', 'Tempo', '用时', 'Время', 'Zeit', 'Temps'],
  hits: ['Hits / throws', 'Aciertos / lanzamientos', 'Colpi / lanci', '命中 / 投掷', 'Попадания / броски', 'Treffer / Würfe', 'Touchés / lancers'],
  health: ['Health left', 'Vida restante', 'Salute rimasta', '剩余生命值', 'Осталось здоровья', 'Restleben', 'Vie restante'],
  player: ['Player', 'Jugador', 'Giocatore', '玩家', 'Игрок', 'Spieler', 'Joueur'],
  loading: ['Loading scores…', 'Cargando puntajes…', 'Caricamento punteggi…', '正在加载分数…', 'Загрузка результатов…', 'Ergebnisse werden geladen …', 'Chargement des scores…'],
  empty: ['Who will be the first to win?', '¿Quién conseguirá la primera victoria?', 'Chi vincerà per primo?', '谁会率先获胜？', 'Кто победит первым?', 'Wer wird als Erstes gewinnen?', 'Qui remportera la première victoire ?'],
  unavailable: ['Scores are temporarily unavailable.', 'El ranking no está disponible por el momento.', 'I punteggi non sono disponibili al momento.', '暂时无法加载分数。', 'Результаты временно недоступны.', 'Die Bestenliste ist gerade nicht verfügbar.', 'Les scores sont temporairement indisponibles.'],
  refresh: ['Refresh', 'Actualizar', 'Aggiorna', '刷新', 'Обновить', 'Aktualisieren', 'Actualiser'],
  close: ['Close', 'Cerrar', 'Chiudi', '关闭', 'Закрыть', 'Schließen', 'Fermer'],
  saving: ['Saving score…', 'Guardando puntaje…', 'Salvataggio punteggio…', '正在保存分数…', 'Сохранение результата…', 'Ergebnis wird gespeichert …', 'Enregistrement du score…'],
  saved: ['Score recorded', 'Puntaje registrado', 'Punteggio registrato', '分数已记录', 'Результат записан', 'Ergebnis erfasst', 'Score enregistré'],
  saveFailed: ['Could not save score', 'No se pudo guardar el puntaje', 'Punteggio non salvato', '无法保存分数', 'Не удалось сохранить результат', 'Speichern fehlgeschlagen', 'Impossible d’enregistrer le score'],
  guest: ['Sign in to rank online', 'Iniciá sesión para entrar al ranking', 'Accedi per entrare in classifica', '登录后可参与排名', 'Войди, чтобы попасть в рейтинг', 'Anmelden für die Bestenliste', 'Connecte-toi pour entrer au classement'],
  yourHealth: ['Your health', 'Tu vida', 'La tua salute', '你的生命值', 'Твоё здоровье', 'Dein Leben', 'Ta vie'],
  boss: ['Portal monster', 'Monstruo de los portales', 'Mostro dei portali', '传送门怪兽', 'Монстр порталов', 'Portalmonster', 'Monstre des portails'],
  rock: ['Get close to a rock', 'Acercate a una roca', 'Avvicinati a una roccia', '靠近一块石头', 'Подойди к камню', 'Geh zu einem Stein', 'Approche-toi d’un rocher'],
  pickup: ['Rock picked up!', '¡Agarraste una roca!', 'Hai raccolto una roccia!', '捡到一块石头！', 'Камень подобран!', 'Stein aufgehoben!', 'Rocher ramassé !'],
  throwRock: ['Throw', 'Lanzar', 'Lancia', '投掷', 'Бросить', 'Werfen', 'Lancer'],
  flee: ['The monster is fleeing', 'El monstruo está huyendo', 'Il mostro sta fuggendo', '怪兽正在逃跑', 'Монстр убегает', 'Das Monster flieht', 'Le monstre s’enfuit'],
  approach: ['It’s coming for you!', '¡Viene hacia vos!', 'Ti sta venendo addosso!', '它朝你冲过来了！', 'Он идёт на тебя!', 'Es kommt auf dich zu!', 'Il fonce sur toi !'],
  grabbing: ['It’s picking up a rock!', '¡Está levantando una roca!', 'Sta afferrando una roccia!', '它正抓起石头！', 'Он поднимает камень!', 'Es hebt einen Stein auf!', 'Il ramasse un rocher !'],
  windup: ['It’s about to charge!', '¡Prepara una embestida!', 'Sta per caricarti!', '它准备冲撞！', 'Он готовится к рывку!', 'Es setzt zum Angriff an!', 'Il se prépare à charger !'],
  lunge: ['Dodge to the side!', '¡Esquivá hacia un lado!', 'Schiva di lato!', '向侧面闪避！', 'Уклонись в сторону!', 'Weich zur Seite aus!', 'Esquive sur le côté !'],
  recover: ['Now’s your chance to throw', 'Aprovechá para lanzar', 'È il momento di lanciare', '趁现在投掷', 'Самое время бросать', 'Jetzt kannst du werfen', 'C’est le moment de lancer'],
  throw: ['Rock incoming!', '¡Roca en el aire!', 'Roccia in arrivo!', '石头飞过来了！', 'Летит камень!', 'Ein Stein fliegt auf dich zu!', 'Rocher en approche !'],
  hit: ['Direct hit!', '¡Impacto directo!', 'Centro!', '直接命中！', 'Прямое попадание!', 'Volltreffer!', 'En plein dans le mille !'],
  jump: ['The monster jumped!', '¡El monstruo saltó!', 'Il mostro ha saltato!', '怪兽跳起来了！', 'Монстр прыгнул!', 'Das Monster ist gesprungen!', 'Le monstre a sauté !'],
  hanging: ['It grabbed a crystal', 'Se colgó de un cristal', 'Si è appeso a un cristallo', '它挂在水晶上', 'Он повис на кристалле', 'Es hängt an einem Kristall', 'Il s’est accroché à un cristal'],
  dodge: ['It dodged the rock!', '¡Esquivó la roca!', 'Ha schivato la roccia!', '它躲开了石头！', 'Он уклонился от камня!', 'Es ist dem Stein ausgewichen!', 'Il a esquivé le rocher !'],
  outside: ['Return to the quarry', 'Volvé a la cantera', 'Torna alla cava', '返回采石场', 'Вернись в карьер', 'Zurück zum Steinbruch', 'Retourne à la carrière']
} satisfies Record<string, Translations>

export type TextKey = keyof typeof text
export type Copy = (key: TextKey) => string

export function translate(locale: Locale, key: TextKey) {
  return text[key][LOCALES.indexOf(locale)]
}

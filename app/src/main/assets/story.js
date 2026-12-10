"use strict";
const WORLDS = {
  muni: {name:"Кот Муни", short:"Кот Муни", color:"#384e71"},
  sea: {name:"Подводный Бульк", short:"Подводный Бульк", color:"#23635e"},
  tower: {name:"Башня Верзилы", short:"Башня Верзилы", color:"#845934"},
  moon: {name:"Голодная Луна", short:"Голодная Луна", color:"#414067"},
  pop: {name:"Хантрикс", short:"Хантрикс", color:"#854263"},
  clinic: {name:"Больница чудиков", short:"Больница чудиков", color:"#37675b"}
};
const WORLD_KEYS = Object.keys(WORLDS);
const GENRES = ["Приключения","Мистика","Юмор","Страшилки"];

// A route owns its scenes from the first fork to the epilogue. Its second
// choice unlocks a technique that stays available until the final decision.
function capital(text) {
  return text[0].toLocaleUpperCase("ru") + text.slice(1);
}

function atPlace(route, phrase) {
  return capital(route.place) + " " + phrase;
}

function routeEntry(story, route) {
  if (route.scene === "dive") return "Мы доходим до посадочного трапа. Капитан встречает нас " + route.place + ".";
  if (route.scene === "climb") return "Мы сворачиваем к зелёной отметке. Первый круг ждёт нас " + route.place + ".";
  if (route.scene === "decoy") return "Муни бросается за нами. Мы успеваем укрыться " + route.place + ".";
  if (route.scene === "chase") return "Муни пускается в погоню. Мы замечаем ближайшую отметку " + route.place + ".";
  if (story.w === "muni") return "Мы сворачиваем с дороги, и Муни пробегает мимо. Теперь можно остановиться " + route.place + ".";
  if (story.w === "tower") return "Мы добираемся до зелёной площадки " + route.place + ". Верзила проползает мимо безопасной черты.";
  if (story.w === "sea") return "Мы выбираем сухой путь и останавливаемся " + route.place + ". От воды нас отделяет ограждение.";
  return "Мы подходим ближе и останавливаемся " + route.place + ".";
}

function optionsAt(story, path) {
  const page = path.length;
  if (page === 0) return story.routes.map(route => [SCENES[route.scene].label + " " + route.place, routeEntry(story, route)]);
  const scene = SCENES[story.routes[path[0]].scene];
  if (page === 1) return scene.pages[0].moves;
  if (page === 5) return scene.pages[5].moves;
  const technique = path[1];
  const rows = {2:1, 3:3, 4:4};
  const common = scene.pages[rows[page]].moves;
  if (page === 4 && path[2] !== 0 && path[3] !== 0) return common;
  const offset = page === 3 ? (technique + path[2]) % 3 : technique;
  return [scene.tactics[technique][page-2], common[(offset+1)%3], common[(offset+2)%3]];
}

function endingNumber(path) {
  const [route, technique,,, move] = path;
  if (path[2] !== 0 && path[3] !== 0) return 6 * route + move;
  return 6 * route + (move === 0 ? 3 + technique : (technique + move) % 3);
}

function readPage(story, path) {
  if (path.length > 5 || path.some(i => !Number.isInteger(i) || i < 0 || i > 2)) throw Error("Некорректный выбор");
  const page = path.length;
  if (!page) {
    const places = story.routes.map(r => atPlace(r,SCENES[r.scene].landmark) + ".");
    return {title:story.title, paragraphs:story.feature?.opening || [story.hook,places[0],places.slice(1).join(" ")], choices:optionsAt(story,path).map(m=>m[0])};
  }
  const route = story.routes[path[0]], scene = SCENES[route.scene];
  const feature = story.feature?.scenes[route.scene];
  const render = value => value.replaceAll("@",scene.marker);
  const previous = optionsAt(story,path.slice(0,-1))[path[page-1]][1];
  let paragraphs;
  switch (page) {
    case 1:
      paragraphs = [feature?.entry || previous, feature?.intro || scene.pages[0].body, route.clue];
      break;
    case 2:
      paragraphs = [previous, feature?.next || scene.pages[1].body, story.turn + " " + scene.prepare];
      break;
    case 3:
      paragraphs = [previous, feature?.middle || scene.middle, scene.memory[path[1]] + " " + story.pulse];
      break;
    case 4:
      paragraphs = [previous, feature?.crisis || scene.pages[4].body, scene.decision + " Осталось " + story.goal + "."];
      break;
    case 5:
      paragraphs = [previous, scene.pages[5].body + " " + scene.release, route.finish];
      break;
  }
  const titles = [null,0,1,3,4,5];
  return {title:scene.titles[titles[page]], paragraphs:paragraphs.map(render), choices:optionsAt(story,path).map(m=>render(m[0]))};
}

function epilogue(story, path, move) {
  if (path.length !== 5 || !Number.isInteger(move) || move < 0 || move > 2) throw Error("Некорректный эпилог");
  const route=story.routes[path[0]];
  const after = story.feature?.scenes[route.scene].coda || story.after;
  return optionsAt(story,path)[move][1] + " " + after;
}

import { envConfig } from "virtual:env-config";

$("#nocss .requestedStylesheets").html(
  "Requested stylesheets:<br>" +
    (
      [
        ...document.querySelectorAll("link[rel=stylesheet"),
      ] as HTMLAnchorElement[]
    )
      .map((l) => l.href)
      .filter((l) => /\/css\/style/gi.test(l))
      .join("<br>"),
);

$("#nocss .requestedJs").html(
  "Requested Javascript files:<br>" +
    ([...document.querySelectorAll("script")] as HTMLScriptElement[])
      .map((l) => l.src)
      .filter((l) => /(\/js\/mon|\/js\/vendor)/gi.test(l))
      .join("<br>") +
    "<br><br>Client version:<br>" +
    envConfig.clientVersion,
);

// styled by the inline <style> in html/warnings.html
const key = (name: string): string => `<span class="noCssKey">${name}</span>`;

if (window.navigator.userAgent.toLowerCase().includes("mac")) {
  $("#nocss .keys").html(`${key("Cmd")} + ${key("Shift")} + ${key("R")}`);
} else {
  $("#nocss .keys").html(`${key("Ctrl")} + ${key("Shift")} + ${key("R")}`);
}

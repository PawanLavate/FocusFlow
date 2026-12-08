const params = new URLSearchParams(location.search);
const reason = params.get("reason");
document.querySelector("#go-back").addEventListener("click", () => history.back());
if (reason === "time" || reason === "visits" || reason === "schedule" || reason === "focus") {
  const site = params.get("site") || "this website";
  const heading = reason === "schedule" || reason === "focus" ? "Focus time is active." : "Daily limit reached.";
  const detail = reason === "time" ? "time limit" : "visit limit";
  document.querySelector("#blocked-heading").textContent = heading;
  document.querySelector("#blocked-message").textContent = reason === "schedule" || reason === "focus"
    ? `${site} is blocked during your focus session.`
    : `You’ve reached today’s ${detail} for ${site}. Your access will reset tomorrow.`;
}

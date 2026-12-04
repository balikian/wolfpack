// Questions for the pack name generator. All optional; at least one answer
// is needed. Answers are sent to Claude to suggest names and never saved.

export const PACK_NAME_QUESTIONS = [
  {
    id: "story",
    label: "A memorable thing that happened to you outdoors",
    placeholder: "Fell in the river trying to land a steelhead",
  },
  {
    id: "skill",
    label: "What you're particularly good at out there",
    placeholder: "Finding chanterelles nobody else can see",
  },
  {
    id: "loves",
    label: "What you love doing outdoors",
    placeholder: "Night hikes, fly fishing, cooking over a fire",
  },
  {
    id: "symbol",
    label: "An animal, place or thing you'd like in your name",
    placeholder: "Ravens, the Hoh rainforest, my old green truck",
  },
  {
    id: "teased",
    label: "Something the pack teases you about",
    placeholder: "Always the last one up the trail",
  },
] as const;

export type PackNameQuestionId = (typeof PACK_NAME_QUESTIONS)[number]["id"];

export const ANSWER_MAX = 300;

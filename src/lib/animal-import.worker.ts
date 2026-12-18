import { reviewAnimalImportRows, type AnimalImportReviewRow } from "./animal-import";

const scope = self as unknown as {
  onmessage: (event: MessageEvent<Parameters<typeof reviewAnimalImportRows>>) => void;
  postMessage: (rows: AnimalImportReviewRow[]) => void;
};

scope.onmessage = (event) => {
  scope.postMessage(reviewAnimalImportRows(...event.data));
};

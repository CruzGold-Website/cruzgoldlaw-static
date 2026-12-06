# Booking quiz photos: where they come from

The photos on the quiz answer tiles (`images/quiz/*.webp`) are, for now, copies of photos the firm
already uses: four from this site (`images/redesign/`) and six from the ad funnel (lp.cruzgoldlaw.com).
No licence record for them was found in either repository, so they are due to be replaced with
generated images made from the prompts below (no real person, no third-party licence or model release
to track). Until that is done, treat their licence as unconfirmed. `images/quiz/zachary.webp` is the firm's own photo of attorney
Zachary Gold. The "as seen in" logos (`images/quiz/logos/`) are the publications' own marks.

To replace a photo: generate a new one from its prompt (or a new prompt, recorded here), then

```bash
cwebp -q 68 -resize 600 0 <new image> -o images/quiz/<name>.webp
```

Tiles are shown at 16:10 and 4:3, cropped from the centre, so keep the subject in the middle.

## Rules for every prompt

Photorealistic editorial photograph, natural light, warm and hopeful mood, shallow depth of field,
landscape 3:2, subject centred with room to crop on all sides. No text, lettering, captions,
watermarks, logos, brand names, government seals or emblems anywhere in the image. No real or
recognisable person, no celebrity likeness. Hands and faces anatomically correct. Where a U.S. flag
appears it is a plain flag, softly out of focus.

## Prompts

| File | Answer | Prompt |
|---|---|---|
| `family.webp` | Family or marriage visa | A young couple in winter coats embracing tightly on a city sidewalk after a long time apart, his face visible and smiling with eyes closed, brick buildings softly blurred behind them. |
| `work.webp` | Work visa | A confident professional man in his thirties in a dark overcoat and suit walking through a bright modern glass office corridor, pulling a small carry-on suitcase and smiling as he talks on a phone. |
| `citizenship.webp` | Green card or citizenship | Close view of a woman in a white blouse holding her right hand over her heart at a naturalization oath ceremony, chin lifted, calm and proud, a plain American flag softly blurred behind her. |
| `other.webp` | Something else | Overhead view of a desk with a wooden judge's gavel, a plain navy-blue passport-style booklet with a blank cover, a stack of white paper forms with no readable writing, and a folded American flag at the edge of the frame. |
| `me.webp` | Me | Close view of one person's hand holding a plain navy-blue passport-style booklet with a blank cover and a blank boarding pass tucked inside, against a soft grey background. |
| `spouse.webp` | My spouse or fiancé(e) | A happy couple in their late twenties walking hand in hand on a wide sandy beach on a breezy day, laughing, her left hand showing an engagement ring, soft overcast light. |
| `relative.webp` | Another family member | An adult daughter standing between her grey-haired father and mother in a bright living room, all three with arms around each other and laughing. |
| `employer.webp` | An employee or my business | Two people at a bright office desk reviewing and signing employment paperwork with no readable writing, one holding a pen, a laptop to the side, a small plain American flag on a stand on the desk. |
| `inside-us.webp` | Inside the United States | Street-level view looking up at a row of plain American flags hanging from the stone facade of buildings on a sunny American city street, blue sky. |
| `outside-us.webp` | Outside the United States | A long row of many different national flags on tall flagpoles moving in the wind against a clear blue sky, seen from below. |

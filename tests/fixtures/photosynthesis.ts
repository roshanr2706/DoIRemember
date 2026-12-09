// Original text written for these tests.
export const SOURCE = `Photosynthesis is the process plants use to turn light energy into chemical energy. It takes place mainly in the chloroplasts of leaf cells. Chlorophyll, a green pigment, absorbs red and blue light most strongly. During the light-dependent reactions, water molecules are split and oxygen is released as a by-product. The Calvin cycle then uses carbon dioxide, ATP and NADPH to build glucose. In 1779, Jan Ingenhousz showed that plants need sunlight to produce oxygen.`;

export const REORDERED = `In 1779, Jan Ingenhousz showed that plants need sunlight to produce oxygen. Chlorophyll, a green pigment, absorbs red and blue light most strongly. Photosynthesis is the process plants use to turn light energy into chemical energy. The Calvin cycle then uses carbon dioxide, ATP and NADPH to build glucose. It takes place mainly in the chloroplasts of leaf cells. During the light-dependent reactions, water molecules are split and oxygen is released as a by-product.`;

export const TYPOS = `Photosynthsis is the proces plants use to turn light energy into chemical energy. It takes place mainly in the chloroplasts of leaf cels. Chlorophyl, a green pigmnt, absorbs red and blue light most strongly. During the light-dependant reactions, water molecules are split and oxygen is relesed as a by-product. The Calvin cycle then uses carbon dioxide, ATP and NADPH to build glucose. In 1779, Jan Ingenhouz showed that plants need sunlight to produce oxygen.`;

export const PARAPHRASE = `Plants use photosynthesis to change light energy into chemical energy.
This mostly happens inside chloroplasts in the cells of leaves.
The green pigment chlorophyll absorbs mostly red and blue light.
In the light dependent reactions water gets split and oxygen is released.
Then the Calvin cycle builds glucose using carbon dioxide plus ATP and NADPH.
Jan Ingenhousz showed in 1779 that plants need sunlight to make oxygen.`;

export const HALF = `Photosynthesis is the process plants use to turn light energy into chemical energy. It takes place mainly in the chloroplasts of leaf cells. Chlorophyll, a green pigment, absorbs red and blue light most strongly.`;

export const OFF_TOPIC = `The French Revolution began in 1789 when citizens stormed the Bastille. King Louis XVI was executed and the monarchy was abolished. Napoleon later rose to power as emperor.`;

export const WRONG_YEAR = SOURCE.replace('In 1779', 'In 1850');

export const RUN_ON = SOURCE.replace(/[.,]/g, '').toLowerCase();

export const WITH_EXTRA = `${SOURCE} The Krebs cycle happens in mitochondria and releases carbon dioxide. Fungi also perform photosynthesis using special enzymes.`;

export const LIST_SOURCE = `Steps of the scientific method:
- Ask a question about something you observe.
- Do background research on the topic.
- Form a testable hypothesis.
- Run an experiment to test the hypothesis.
- Analyze the data and draw a conclusion.`;

export const LIST_RECALL = `scientific method steps
form a testable hypothesis
ask a question about something you observe
analyze the data and draw a conclusion
do background research on the topic
run an experiment to test the hypothesis`;

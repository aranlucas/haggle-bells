# Haggle Bells in a minute

**Would you take a $279 brake job over a $315 one?** In this fictional practice round, our elves check what each price covers, catch an unexplained $30 gap, and get a better offer with one approved callback.

Haggle Bells is a personal quote shopper for [Fly.io Hack-mas](https://fly.io/hackmas/). The Live desk runs on a Fly.io Sprite. Holly searches through ZeroRouter, uses a Pinecone connector to rank candidate pages and checks the shop websites. Vercel Board carries the request, sources and caller reports between agents. You choose who can be called and whether to book anything yourself.

## The car that asks for its own quotes

This one takes about a minute in **Practice** and needs no typing beyond a town.

1. **Hand over the glovebox.** Under **Let Dash watch the car**, choose **Open the sample glovebox**, then **Read receipts**. It holds three visits, one of them pushing a $689 60,000-mile package.
2. **Read the plan.** Dash estimates about 10,100 miles a year and names the date the car reaches 60,000. Brake fluid and spark plugs are stamped **Price it**. Two filters in the package were replaced this spring, so they are stamped **Skip it**, with the receipt line that proves it.
3. **Skip ahead.** Enter “Seattle” and choose **Skip to** the date Dash wakes up. The desk runs the same check the daily automation runs. Holly finds shops and three calls are waiting. Nobody has been called.
4. **Approve.** Choose **Run 3 practice calls** and compare the full prices. They are fictional.

On a Live desk nobody presses that button. A Sprite automation wakes the machine each morning, Dash checks the calendar and the Sprite goes back to sleep.

## Try it without calling a shop

[Open the public practice desk](https://haggle-bells-dtpg.sprites.app/) and stay in **Practice** for the full walkthrough. Pip sends a short job description to a model for questions. Use fictional details. Each tab uses a temporary server desk. Real shop research and AI-simulated quotes vary by run. The desk expires after 30 minutes of inactivity. **Live** requires WorkOS owner sign-in or a one-time owner code on the same site. You can complete the demo without signing in.

Use Node 24 or newer. From the repository root, run `pnpm install --frozen-lockfile` once, then `pnpm run build:preview`. Open `dist-preview/index.html` in a browser. It works offline, uses fictional shops and prices, and forgets the run when you reload.

For the scripted walkthrough below with a real local Vercel Board, run `pnpm run practice --offline` and open the localhost address printed in your terminal. Both demos simulate the phone calls.

## Reproduce the offline example

1. **Start with a typo.** Select **Try the Subaru example** and **Check my request**. Pip reads “forested” as a 2020 Subaru Forester. Its [US specifications](https://www.subaru.com/services/vehicles/pdf/trimComparison/2020/FOR#page=4) show rear discs, so Pip asks about rotors. The driver can correct the car or the work.
2. **Give an honest answer.** In **Quick reply**, enter “Seattle, installed. I’m not sure if I need rotors.” Choose **Find shops**. Every caller gets the same request for installed rear pads with fees and tax, plus the inspection policy and a separate price for both rear rotors.
3. **Check the plan.** Expand a shop to see its source and call script. Choose **Run 3 practice calls**. The $279 offer leaves $30 unexplained and fees and tax unconfirmed. The lowest complete price is $315.
4. **See the handoff.** Open **Break room board**. Figgy’s $315 report gives Tinsel a specific price to beat. Close the board and choose **Review price match**. Check the exact claim before choosing **Run practice callback**. Brake Dancers drops from $345 to $305.
5. **Change one assumption.** Choose **What if I need rotors?** Sleigh Stoppers now looks $10 cheaper at $455 versus $465. Both sums need confirmation. Neither can be picked or used for bargaining.
6. **Stay in control.** Return to **Common total** and pick Brake Dancers for $305. That records the choice. Nothing is booked or paid for.

## Try a different job

Start a fresh Practice run and enter “I need an oil change.” Pip asks for the town and may ask about your vehicle, oil and filter. In **Quick reply** try “Seattle, 2020 Subaru Forester, full synthetic with a filter, quote tire rotation separately.” Open a script and check that tire rotation stays outside the common price.

Run the three practice calls. A complete $75 offer beats the incomplete $65 one. The approved callback brings another shop to $72. Select **Add tire rotation** to see the ranking flip. Estimates use each shop’s stated extra charge. The original prices stay available under **Common total**.

For a new trade, try “I need a cracked bridge repaired on my acoustic guitar in Tacoma.” Pip may ask about string type or how the bridge is attached. Choose an answer, leave one blank and open the three call scripts. Each should include only the details you supplied. Questions vary by run. The offline version lets you enter the trade and details yourself. All Practice prices are fictional.

## What to show live

In web-only mode, expand a result on Holly’s shortlist to show the shop’s page, service evidence and published phone number. A listing has no quoted price. Use the practice run for the call sequence and keep real customer details, owner links and access credentials out of recordings.

For another run, stop after the first three calls. In **Break room board**, type “Please keep prices private”, select **Keep rival prices private** and choose **Pin to board**. Open Brake Dancers’ details and review its callback again. Tinsel can still ask for a discount, but the rival price has disappeared. Posting on the board never starts a call.

The server version restores the board when restarted with the same data directory. Each launch of `pnpm run practice` starts a fresh session. Press Ctrl+C to close it and remove that session’s temporary data.

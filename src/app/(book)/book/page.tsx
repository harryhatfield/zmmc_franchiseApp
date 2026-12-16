import { connection } from "next/server";
import { getDb } from "@/db/client";
import { DISCOVERY, timeRange } from "@/lib/discovery";
import { publicDays } from "@/server/discovery/days";
import { kickDiscoveryJobs } from "@/server/discovery/jobs";
import { formToken, turnstileSiteKey } from "@/server/discovery/spam";
import { BookingForm } from "./booking-form";
import { HeroVideo } from "./hero-video";

const monthDay = (iso: string, year = false) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(
    new Date(`${iso}T12:00:00Z`),
  );

export default async function BookPage() {
  await connection();
  kickDiscoveryJobs();
  const days = await publicDays(getDb());
  const first = days[0];
  const last = days[days.length - 1];
  const capacity = first?.capacity ?? DISCOVERY.defaultCapacity;
  const time = first ? timeRange(first.startTime, first.endTime) : "10:00 to 15:00";
  const venue = first?.venue ?? "Hampton Estate, Surrey";
  const span = first && last ? (first === last ? `Saturday ${monthDay(first.dayDate, true)}` : `Saturdays, ${monthDay(first.dayDate)} to ${monthDay(last.dayDate, true)}`) : "Dates to be announced";

  return (
    <main>
      <section className="hero">
        <HeroVideo />
        <div className="wrap hgrid">
          <div className="htext">
            <div className="eyebrow">Franchise · Discovery Days</div>
            <h1>See a working hub before you commit.</h1>
            <p>
              Spend a Saturday at Hampton Estate in Surrey, a working Zero Miles hub. See the on-farm processing container in action, walk the pasture, meet
              the team and find out whether running your own hub is right for your farm.
            </p>
            <div className="facts2">
              <div className="when">{span}</div>
              <ul>
                <li>
                  <span>
                    <b>{venue}</b>. what3words and location details sent when you book
                  </span>
                </li>
                <li>{time}, every other Saturday</li>
                <li>Limited to {capacity} farms a day</li>
                <li>For farmers in England ready to start in the {DISCOVERY.season} season</li>
              </ul>
            </div>
            <div>
              <a className="cta" href="#choose">
                Book a place
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="band onteal" id="choose">
        <div className="wrap">
          <div className="head">
            <div className="eyebrow">Reserve your place</div>
            <h2>Book your Discovery Day. Places are limited.</h2>
          </div>
          <div className="limit" role="note">
            <b>Please only book if you are genuinely interested in the opportunity and in a position to start in the {DISCOVERY.season} season.</b>{" "}
            Curious, but not there yet? Email <a href={`mailto:${DISCOVERY.visits}`}>{DISCOVERY.visits}</a> and we can arrange a farm visit separately.
          </div>
          <BookingForm initialDays={days} formToken={formToken()} turnstileSiteKey={turnstileSiteKey()} infoLine={`Every other Saturday, ${time}, at ${venue}. What3words and full location details are sent when you book.`} />
        </div>
      </section>

      <section className="band sand">
        <div className="wrap">
          <div className="head">
            <div className="eyebrow">On the day</div>
            <h2>What you&apos;ll see and do</h2>
          </div>
          <div className="cards">
            <div className="card">
              <div className="badge">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3" y="7" width="18" height="12" rx="1" />
                  <path d="M3 11h18M8 7v12M16 7v12" />
                </svg>
              </div>
              <h3>The container, working</h3>
              <p>See the 40ft on-farm processing container set up at a working hub and talked through step by step.</p>
            </div>
            <div className="card">
              <div className="badge">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 20h18M5 20V11l7-5 7 5v9" />
                  <path d="M9 20v-5h6v5" />
                </svg>
              </div>
              <h3>Birds on pasture</h3>
              <p>Walk the field, see the chicken tractors and how the birds are reared, moved and cared for through the season.</p>
            </div>
            <div className="card">
              <div className="badge">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 20V10M12 20V4M20 20v-7" />
                </svg>
              </div>
              <h3>The numbers, under NDA</h3>
              <p>Sign our NDA and we&apos;ll take you through the franchise figures face to face, with time to ask the hard questions.</p>
            </div>
            <div className="card">
              <div className="badge">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="9" cy="8" r="3" />
                  <circle cx="17" cy="9" r="2.5" />
                  <path d="M3 20c0-3 2.7-5 6-5s6 2 6 5M14.5 15.5c2.8-.4 6.5.8 6.5 4.5" />
                </svg>
              </div>
              <h3>Time with the founders</h3>
              <p>Talk to Harry and Maciej about territories, training, set-up and what a season really looks like.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <div className="pics">
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/discovery/tractors.jpg" alt="Mobile chicken tractors on pasture with birds inside" loading="lazy" />
            </figure>
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/discovery/birds.jpg" alt="Three pasture-raised chickens in long grass" loading="lazy" />
            </figure>
          </div>
          <div className="head">
            <div className="eyebrow">Who we are</div>
            <h2>One farm. One container. A better way of doing it.</h2>
          </div>
          <div className="whogrid">
            <p>
              The Zero Miles Meat Company puts poultry production back in the hands of the farmers who raise it. Our birds live on pasture in mobile tractors
              and are processed in an on-farm container, then sold through the farm gate, local butchers and farm shops, without ever leaving the farm to be
              processed.
            </p>
            <p>
              The model has been run and proven at our founding hub. Founding franchise territories are now open in England, and Discovery Days are the step
              where you see it working for yourself before you apply.
            </p>
          </div>
        </div>
      </section>

      <section className="band onteal close">
        <div className="wrap">
          <div className="eyebrow">Spring and summer 2027</div>
          <h2>Save your place on a Discovery Day</h2>
          <p>
            {venue}. {span}. Limited to {capacity} farms a day.
          </p>
          <a className="cta" href="#choose">
            Book a place
          </a>
        </div>
      </section>
    </main>
  );
}

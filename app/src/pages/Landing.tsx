export default function Landing() {
  return (
    <>
      <section className="hero field-bg">
        <div className="wrap">
          <div className="field-copy">
            <h1 className="lg">Pay creators for posts that stay up.</h1>
            <p className="lede">Each post&rsquo;s fee is locked on X Layer and released only when the post is verified. If it never goes up, or comes down, the money goes back.</p>
            <div className="cta">
              <a className="btn y lg" href="#/new">Start a campaign</a>
              <a className="btn o lg" href="#/c/2">Open a claim link</a>
            </div>
          </div>
        </div>
      </section>

      <section className="sec" aria-labelledby="how">
        <div className="wrap">
          <h2 id="how" className="sr">How it works</h2>
          <div className="how">
            <div className="st"><h3>Describe it</h3><p>Type the campaign as a sentence. Edit the draft, then confirm. Nothing is funded before that.</p></div>
            <div className="st"><h3>Share a claim link</h3><p>Creators take one open slot with a wallet and an X handle. A claim with no post in 72 hours reopens.</p></div>
            <div className="st"><h3>Pay when verified</h3><p>A check on two public sources releases the fee, less 2.5%. A failed check refunds what is left, with no fee.</p></div>
          </div>
          <p className="stage-note"><b>Optional: pay in stages.</b> Split a payout into up to three dated payments. Each one needs a fresh check that the post is still up.</p>
        </div>
      </section>
    </>
  )
}

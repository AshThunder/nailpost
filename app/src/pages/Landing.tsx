import { Check } from '@/components/bits'

export default function Landing() {
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div>
            <h1 className="lg">Pay creators for posts that stay up.</h1>
            <p className="lede">Fund paid X posts on X Layer. Each creator&rsquo;s fee is locked in its own container and released only after Nailpost verifies the post is live and on terms. If it never goes up, or comes down, the money goes back.</p>
            <div className="cta">
              <a className="btn y lg" href="#/new">Start a campaign</a>
              <a className="btn o lg" href="#/creator">I&rsquo;m a creator</a>
            </div>
            <p className="note">Describe a campaign in one sentence. Share one claim link. Pay only for verified posts.</p>
          </div>
          <div className="stage deal-stage" aria-label="Example deal">
            <div className="dealcard">
              <div className="rc-head"><h2>Deal 14 for @devbrief</h2><span>Post live</span></div>
              <p className="amt">100.00<small>USDC</small></p>
              <p className="cont">Held in container 4113.2.468.tape on X Layer</p>
              <div className="flow">
                <div className="done"><i><Check /></i><b>Funded</b>Locked by the project</div>
                <div className="done"><i><Check /></i><b>Post verified</b>Author, link and #tag match</div>
                <div className="now"><i /><b>Release</b>After the final check</div>
              </div>
            </div>
            <article className="postcard" aria-label="Example X post">
              <div className="who2"><span className="av" aria-hidden="true">D</span><div><b>Dev Brief</b><span>@devbrief</span></div></div>
              <p>Shipping on X Layer this week. Every paid post is escrowed until it is verified <span className="hl">#TapeOut</span> <span className="hl">web3.okx.com/xlayer</span></p>
              <p className="ver"><i><Check /></i>Verified on 2 public sources</p>
            </article>
          </div>
        </div>
      </section>

      <section className="sec" aria-labelledby="how">
        <div className="wrap">
          <h2 id="how">Money moves only when the post is real.</h2>
          <p className="sub">No invoices, no trust me. The fee for every post sits on X Layer in a container that exists for that one deal.</p>
          <div className="how">
            <div className="st"><h3>Describe it</h3><p>Type the campaign as a sentence. Nailpost drafts creators, budget, dates and the rules each post must meet. You edit, then confirm.</p></div>
            <div className="st"><h3>Lock it per deal</h3><p>Each creator slot is its own deal with its own TapeOut container. Setup fees for every slot are shown and paid up front.</p></div>
            <div className="st"><h3>Paid when verified</h3><p>The verifier checks the post on two public sources: right author, still up, link and tag present. Then the creator is paid, less 2.5%.</p></div>
          </div>
        </div>
      </section>

      <section className="sec" style={{ paddingTop: 0 }} aria-label="Campaigns and claim links">
        <div className="wrap">
          <div className="split">
            <div className="blk y">
              <div>
                <h3>Campaign chat</h3>
                <p>Write it the way you would say it. The draft is checked field by field, and nothing is funded until you press confirm.</p>
              </div>
              <p className="sentence"><span className="tk amt">$500</span> for <span className="tk cnt">10 creators</span> over <span className="tk dur">a month</span>, must contain <span className="tk rule">#TapeOut</span></p>
              <a className="btn k lg" href="#/new">Open the campaign chat</a>
            </div>
            <div className="blk b">
              <h3>One claim link</h3>
              <p>Share a single link. Creators connect a wallet, enter their X handle and take an open slot. One slot per wallet and per handle.</p>
              <p className="share">nailpost.vercel.app/#/c/2</p>
            </div>
            <div className="blk k">
              <h3>If a post comes down</h3>
              <p>A failed check refunds everything not yet released, with no fee. A claim with no accepted post in 72 hours reopens the slot.</p>
            </div>
          </div>
          <div className="stage-note">
            <span className="sch" aria-hidden="true"><i style={{ width: 40 }} /><i style={{ width: 24 }} /><i style={{ width: 16 }} /></span>
            <p><b>Optional: pay in stages.</b> Split one payout into up to three dated payments. Each one is released after a fresh check that the post is still up.</p>
          </div>
        </div>
      </section>
    </>
  )
}

(define (domain simple_domain)
    (:requirements :strips :typing :negative-preconditions :universal-preconditions :disjunctive-preconditions)
    (:types
        task person
    )

    (:predicates
        (completed ?t - task)
        (assigned ?t - task ?p - person)
        (is_predecessor ?t1 - task ?t2 - task) 
        (free ?p - person) 
    )

    (:action assign_task
        :parameters (?t - task ?p - person)
        :precondition (and
            (not (completed ?t))
            (free ?p)
            (not (assigned ?t ?p))
        )
        :effect (and 
            (assigned ?t ?p) 
            (not (free ?p))    
        )
    )

    (:action complete
        :parameters (?t - task ?p - person)
        :precondition (and
            (not (completed ?t))
            (assigned ?t ?p)
            (forall
                (?pre - task)
                (or (not (is_predecessor ?pre ?t)) (completed ?pre))
            )
        )
        :effect (and
            (completed ?t)
            (not (assigned ?t ?p))
            (free ?p)
        )
    )
)